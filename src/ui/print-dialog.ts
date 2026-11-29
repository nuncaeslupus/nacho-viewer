// Print and Export: the intermediate dialog (D-20) and the three things it can do.

import { diagramsForPaper } from "../render/enhance/mermaid";
import { strings } from "../strings";
import { basename, h } from "./dom";
import type { Backend } from "./ipc";
import { markForPdf, type PdfMark } from "./links";
import { dialogPanel, type Modal } from "./modal";
import { pathOf, type Tab } from "./tabs";

/** Paper text sizes the print dialog offers; the zoom multiplies the sheet's print font. */
const PRINT_SIZES = [
  { label: strings.printDialog.small, zoom: 0.85 },
  { label: strings.printDialog.normal, zoom: 1 },
  { label: strings.printDialog.large, zoom: 1.2 },
] as const;

export interface PrintHost {
  readonly backend: Backend;
  readonly modal: Modal;
  readonly root: HTMLElement;
  readonly active: Tab | null;
  /** A native dialog or a print job is up; shared with Open. */
  dialogOpen: boolean;
  /** Where the next Export's dialog starts when nothing was exported yet. */
  recentFile(): string | undefined;
  show(message: string): void;
}

export class Printing {
  /** The paper text size the dialog last chose. */
  private printZoom = 1;
  /** The last PDF saved, so the next Export starts in its folder.
   * ponytail: forgotten on restart; keep it in Config if that matters. */
  private lastExport: string | undefined;

  constructor(private readonly host: PrintHost) {}

  /** Print: the same page as Export, through the system dialog where the core offers it, else
   * the webview's own print. */
  async print(): Promise<void> {
    const host = this.host;
    if (host.dialogOpen || !host.active) return;
    host.dialogOpen = true;
    this.applyPrintZoom();
    try {
      // `print()` usually blocks until the dialog closes; restoring after it covers a webview
      // that never fires `afterprint`.
      const back = await diagramsForPaper();
      try {
        if (!(await host.backend.printDocument())) window.print();
      } finally {
        back();
      }
    } catch {
      host.show(strings.notices.printFailed);
    } finally {
      host.dialogOpen = false;
    }
  }

  /** The sheet made ready for paper, with its links marked, while `print` makes the PDF. */
  private async printToPdf(print: (marks: PdfMark[]) => Promise<void>): Promise<void> {
    if (!this.host.active) return;
    const back = await diagramsForPaper();
    const { marks, clear } = markForPdf(this.host.active.sheet);
    try {
      await print(marks);
    } finally {
      clear();
      back();
    }
  }

  /** The print dialog's Preview: the PDF Export would save, opened in the system viewer. */
  private async previewPdf(): Promise<void> {
    const host = this.host;
    if (host.dialogOpen || !host.active) return;
    host.dialogOpen = true;
    this.applyPrintZoom();
    try {
      const name = basename(pathOf(host.active)).replace(/\.[^.]*$/, "");
      await this.printToPdf((marks) => host.backend.previewPdf(name, marks));
    } catch {
      host.show(strings.notices.previewFailed);
    } finally {
      host.dialogOpen = false;
    }
  }

  /** Export: the print styling, saved as a PDF where the user picks (D-20). */
  private async exportPdf(): Promise<void> {
    const host = this.host;
    if (host.dialogOpen || !host.active) return;
    host.dialogOpen = true;
    this.applyPrintZoom();
    try {
      const name = basename(pathOf(host.active)).replace(/\.[^.]*$/, "");
      const near = this.lastExport ?? host.recentFile();
      const path = await host.backend.saveDialog(`${name}.pdf`, near);
      if (!path) return;
      this.lastExport = path;
      await this.printToPdf((marks) => host.backend.exportPdf(path, marks));
    } catch {
      host.show(strings.notices.exportFailed);
    } finally {
      host.dialogOpen = false;
    }
  }

  /** The intermediate print page (D-20): pick a paper text size, then print or save as PDF. */
  openDialog(primary: "print" | "export"): void {
    const host = this.host;
    if (host.modal.current || host.dialogOpen || !host.active) return;
    const title =
      primary === "export" ? strings.printDialog.exportTitle : strings.printDialog.title;
    const panel = dialogPanel("print-dialog", title);
    panel.append(h("h2", "", title));

    const sizes = h("div", "print-sizes");
    sizes.setAttribute("role", "radiogroup");
    sizes.setAttribute("aria-label", strings.printDialog.size);
    for (const size of PRINT_SIZES) {
      const button = h("button", "print-size");
      button.dataset.zoom = String(size.zoom);
      button.setAttribute("role", "radio");
      const sample = h("span", "print-sample", strings.printDialog.sample);
      sample.style.fontSize = `${size.zoom}em`;
      button.append(sample, h("span", "print-size-label", size.label));
      button.addEventListener("click", () => this.pickPrintSize(size.zoom));
      sizes.append(button);
    }
    panel.append(sizes);

    // One action, the one the toolbar button asked for, so Print and Export stay distinct.
    const row = h("div", "print-actions");
    const isExport = primary === "export";
    const action = isExport
      ? h("button", "print-save", strings.actions.export)
      : h("button", "print-go", strings.actions.print);
    const cancel = h("button", "print-cancel", strings.printDialog.cancel);
    action.addEventListener("click", () => {
      host.modal.close();
      void (isExport ? this.exportPdf() : this.print());
    });
    // Preview leaves the dialog open, so another size can be tried.
    const preview = h("button", "print-preview", strings.printDialog.preview);
    preview.addEventListener("click", () => void this.previewPdf());
    cancel.addEventListener("click", () => host.modal.close());
    row.append(action, preview, cancel);
    panel.append(row);
    host.modal.show(panel, action);
    this.markPrintSize();
  }

  private pickPrintSize(zoom: number): void {
    this.printZoom = zoom;
    this.markPrintSize();
  }

  private markPrintSize(): void {
    for (const b of this.host.modal.current?.querySelectorAll<HTMLElement>(".print-size") ?? []) {
      const on = Number(b.dataset.zoom) === this.printZoom;
      b.classList.toggle("current", on);
      b.setAttribute("aria-checked", String(on));
    }
  }

  private applyPrintZoom(): void {
    this.host.root.ownerDocument.documentElement.style.setProperty(
      "--print-zoom",
      String(this.printZoom),
    );
  }
}
