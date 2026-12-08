import Gantt from 'frappe-gantt'

/** Use Deck's chart engine without drag handlers that cannot be torn down.
 *
 * Frappe Gantt 1.2.2 installs an anonymous document mouseup listener in its
 * editing handler, even with readonly enabled. Relations edits dates through
 * validated record forms, so this adapter omits those editing-only bindings.
 * The container retains normal browser scrolling and accessible row actions.
 */
export default class ReadonlyGantt extends Gantt {
  /** Row selection is delegated by the Vue component, never an implicit write. */
  bind_bar_events() {}
}
