import type { QuestionInput } from "@/features/questions/input";
import { questionInput } from "@/features/questions/input";
import type { Scope } from "@/features/questions/scope";
import { createQuestion, getQuestion, getSyllabus, listQuestions, reviewQuestions } from "@/features/questions/service";

type Demo = { chapter: string; topic: string; stem: string; options?: string[]; correct: string | number; difficulty: QuestionInput["difficulty"]; explanation: string };

// Written for this project, so they are free to use.
const college: Demo[] = [
  { chapter: "Electric Charges and Fields", topic: "Coulomb's law", difficulty: "easy", stem: "Two point charges repel each other with a force $F$. If the distance between them is doubled, the force becomes", options: ["$2F$", "$\\frac{F}{2}$", "$\\frac{F}{4}$", "$4F$"], correct: "c", explanation: "By Coulomb's law $F \\propto \\frac{1}{r^2}$, so doubling $r$ divides the force by 4." },
  { chapter: "Electric Charges and Fields", topic: "Electric flux", difficulty: "easy", stem: "The SI unit of electric flux is", options: ["$\\mathrm{N\\,m^2\\,C^{-1}}$", "$\\mathrm{N\\,C^{-1}}$", "$\\mathrm{C\\,m^{-2}}$", "$\\mathrm{V\\,m^{-2}}$"], correct: "a", explanation: "Flux is field times area: $\\mathrm{N\\,C^{-1}} \\times \\mathrm{m^2}$." },
  { chapter: "Electric Charges and Fields", topic: "Gauss's law", difficulty: "medium", stem: "A point charge $q$ is at the centre of a cube. The electric flux through **one face** of the cube is", options: ["$\\frac{q}{\\varepsilon_0}$", "$\\frac{q}{6\\varepsilon_0}$", "$\\frac{q}{4\\varepsilon_0}$", "zero"], correct: "b", explanation: "The total flux is $\\frac{q}{\\varepsilon_0}$. By symmetry each of the 6 faces gets an equal share." },
  { chapter: "Electric Charges and Fields", topic: "Electric dipole", difficulty: "medium", stem: "An electric dipole in a uniform electric field feels", options: ["a net force but no torque", "a net force and always a torque", "no net force, but in general a torque", "neither a force nor a torque in any position"], correct: "c", explanation: "The forces on the two charges cancel, but they act along different lines, so $\\tau = pE\\sin\\theta$." },
  { chapter: "Current Electricity", topic: "Ohm's law", difficulty: "easy", stem: "A current of 0.5 A flows through a $12\\,\\Omega$ resistor. Find the potential difference across it, in volts.", correct: 6, explanation: "$V = IR = 0.5 \\times 12 = 6\\ \\mathrm{V}$" },
  { chapter: "Current Electricity", topic: "Resistivity", difficulty: "medium", stem: "A wire of resistance $R$ is stretched to twice its length at constant volume. Its new resistance is", options: ["$R$", "$2R$", "$\\frac{R}{2}$", "$4R$"], correct: "d", explanation: "The length doubles and the area halves, so $R' = \\rho\\frac{2L}{A/2} = 4R$." },
];
const shared: Demo[] = [
  { chapter: "Wave Optics", topic: "Young's double slit", difficulty: "medium", stem: "In Young's double slit experiment, the distance between the slits is halved. The fringe width", options: ["is halved", "is doubled", "does not change", "becomes four times"], correct: "b", explanation: "$\\beta = \\frac{\\lambda D}{d}$, so halving $d$ doubles $\\beta$." },
  { chapter: "Nuclei", topic: "Radioactivity", difficulty: "easy", stem: "What fraction of a radioactive sample remains after 3 half-lives?", options: ["$\\frac{1}{3}$", "$\\frac{1}{6}$", "$\\frac{1}{8}$", "$\\frac{1}{9}$"], correct: "c", explanation: "$\\left(\\frac{1}{2}\\right)^3 = \\frac{1}{8}$" },
  { chapter: "Current Electricity", topic: "Combination of resistors", difficulty: "easy", stem: "Resistors of $3\\,\\Omega$ and $6\\,\\Omega$ are joined in parallel. Find their equivalent resistance in ohms.", correct: 2, explanation: "$R = \\frac{3 \\times 6}{3 + 6} = 2\\,\\Omega$" },
];

/** Leaves the last two college questions waiting, so there is something to review. */
export async function addDemoQuestions(scope: Scope) {
  if ((await listQuestions(scope, { bank: "own" })).total) return false;
  const physics = (await getSyllabus(scope)).find((s) => s.id === "physics")!;
  const list = scope.area === "platform" ? shared : college;
  for (const [i, d] of list.entries()) {
    const chapter = physics.chapters.find((c) => c.name === d.chapter)!;
    const input = questionInput.parse({
      subjectId: "physics", chapterId: chapter.id, topicId: chapter.topics.find((t) => t.name === d.topic)?.id ?? null, difficulty: d.difficulty, type: d.options ? "single" : "numerical", stem: d.stem,
      options: (d.options ?? []).map((text, n) => ({ id: "abcd"[n], text })), correct: d.options ? [d.correct] : [], numericAnswer: d.options ? null : d.correct, tolerance: 0,
      explanation: d.explanation, sourceType: "original", sourceDetail: "", rightsConfirmed: true,
    });
    const id = await createQuestion(scope, input, true);
    if (scope.area === "platform" || i < list.length - 2) {
      const { question } = (await getQuestion(scope, id))!;
      await reviewQuestions(scope, [{ questionId: id, versionId: question.versionId, revision: question.revision }], "approve");
    }
  }
  return true;
}
