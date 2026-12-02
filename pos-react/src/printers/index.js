/**
 * The printer models the POS supports. Each model has its own folder here (printers/xprinter/) and, for anything that runs outside the
 * browser, a matching folder at the repository root (printers/xprinter/: helper app, installers, logo tool). To add a model, make its folder
 * and add it to PRINTER_MODELS; the Device Manager list and the saved value follow.
 */
import { XPRINTER } from "./xprinter";

export const PRINTER_MODELS = [XPRINTER];
export const DEFAULT_PRINTER_MODEL = XPRINTER.id;

/** A saved model id, or the default when it is missing or no longer offered. */
export const printerModelId = (id) => (PRINTER_MODELS.some((m) => m.id === id) ? id : DEFAULT_PRINTER_MODEL);
