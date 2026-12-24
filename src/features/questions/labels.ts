export const typeName = { single: "One correct", multiple: "Multiple correct", numerical: "Numerical" } as const;
export const difficultyName = { easy: "Easy", medium: "Medium", hard: "Hard" } as const;
export const statusName = { draft: "Draft", in_review: "Waiting for review", changes_requested: "Needs changes", approved: "Approved" } as const;
export const sourceName = {
  original: "Written by us", commissioned: "Written for us by someone else", open_licence: "Open licence", official_paper: "Official exam paper", other: "Somewhere else", ai_draft: "Drafted by AI",
} as const;
export const rightsText = {
  college: "I confirm that our college has the right to use this.",
  platform: "I confirm that we may use this commercially, for every college.",
} as const;
export type Area = "college" | "platform";
export const basePath: Record<Area, string> = { college: "/questions", platform: "/platform/questions" };
