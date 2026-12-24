const labels: Record<string, string> = {
  "college.created": "Created the college", "college.resumed": "Resumed the college", "college.suspended": "Suspended the college",
  "college.plan_changed": "Changed the plan", "college.admin_added": "Added a college admin",
  "year.started": "Started an academic year", "class.added": "Added a class", "class.removed": "Removed a class",
  "section.added": "Added a section", "section.removed": "Removed a section", "staff.added": "Added a staff member",
  "students.added": "Added students", "student.moved": "Moved a student", "account.turned_on": "Turned on an account",
  "account.turned_off": "Turned off an account", "password.reset": "Reset a password",
  "question.created": "Wrote a question", "question.changed": "Changed a question", "question.approved": "Approved questions", "question.sent_back": "Sent questions back",
  "question.imported": "Sent imported questions for review", "question.file_read": "Read questions from a file", "question.ai_drafted": "Drafted questions with AI", "question.archived": "Archived a question", "question.restored": "Restored a question", "question.deleted": "Deleted a question",
  "chapter.added": "Added a chapter", "chapter.changed": "Changed a chapter", "chapter.removed": "Removed a chapter", "topic.added": "Added a topic", "topic.removed": "Removed a topic",
  "test.created": "Made a test", "test.published": "Published a test", "test.deleted": "Deleted a test", "test.assigned": "Assigned a test", "test.unassigned": "Removed a section from a test",
  "test.times_changed": "Changed test times", "test.released": "Released marks", "test.late_accepted": "Counted late answers", "test.key_changed": "Corrected an answer and marked again", "test.extra_time": "Gave extra time", "template.saved": "Saved an exam pattern",
  "consent.recorded": "Recorded consent", "consent.withdrawn": "Withdrew consent", "consent.required": "Made consent necessary for tests", "consent.optional": "Stopped asking for consent before tests", "student.erased": "Erased a student's details",
  "platform.two_step_on": "Turned on two-step sign-in",
  "teacher.assigned": "Assigned a teacher", "teacher.unassigned": "Removed a teaching assignment",
};
const time = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });

type Entry = { id: number; at: Date; actorName: string; action: string; detail: Record<string, string | number>; tenantName?: string };

export function Activity({ entries }: { entries: Entry[] }) {
  if (!entries.length) return <p className="card">Nothing has happened yet. Changes will be listed here.</p>;
  return (
    <ul className="card divide-y divide-line py-1!">
      {entries.map((e) => (
        <li key={e.id} className="flex flex-wrap justify-between gap-x-6 py-3">
          <span>
            {labels[e.action] ?? e.action}
            {e.tenantName && `: ${e.tenantName}`}
            <span className="text-soft"> {Object.values(e.detail).join(", ")}</span>
          </span>
          <span className="text-sm text-soft">{e.actorName}, {time.format(e.at)}</span>
        </li>
      ))}
    </ul>
  );
}
