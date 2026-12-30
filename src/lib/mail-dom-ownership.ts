// The mail desk owns its own buttons, labels and focus. Other workspaces
// still receive legacy enhancement; opening/leaving a route is not ignored.
export function outsideMailDesk(record:MutationRecord) {
 const el=record.target instanceof Element?record.target:record.target.parentElement
 return !el?.closest('.mail-desk')
}
