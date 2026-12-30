import { CheckCircle2, XCircle, BookOpen } from "lucide-react";
import { DifficultyBadge, Panel } from "./ui";

/** Question-by-question review of a completed quiz (student results + admin view). */
export default function QuizReview({ questions }) {
    return (
        <div className="space-y-4">
            {questions.map((q, i) => (
                <Panel key={q.id} className="p-5">
                    <div className="flex items-center gap-2 mb-2 flex-wrap">
                        {q.is_correct ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                        ) : (
                            <XCircle className="w-4 h-4 text-red-400" />
                        )}
                        <span className="text-[12px] text-white/40">Question {i + 1}</span>
                        <span className="text-[12px] text-white/25">·</span>
                        <span className="text-[12px] text-white/60">{q.topic}</span>
                        <DifficultyBadge level={q.difficulty} />
                    </div>
                    <p className="text-[14.5px] text-white/90 font-medium mb-3 leading-relaxed">{q.question}</p>
                    <div className="space-y-1.5 mb-3">
                        {q.options.map((opt, idx) => {
                            const correct = idx === q.correct_index;
                            const picked = idx === q.selected_index;
                            return (
                                <div
                                    key={idx}
                                    className={`text-[13px] px-3 py-2 rounded-lg border ${
                                        correct
                                            ? "border-emerald-400/40 bg-emerald-400/10 text-emerald-200"
                                            : picked
                                                ? "border-red-400/40 bg-red-400/10 text-red-200"
                                                : "border-white/[0.07] text-white/55"
                                    }`}
                                >
                                    <span className="font-semibold mr-2">{String.fromCharCode(65 + idx)}.</span>
                                    {opt}
                                    {picked && <span className="ml-2 text-[11px] opacity-70">(selected)</span>}
                                </div>
                            );
                        })}
                        {q.selected_index == null && (
                            <p className="text-[12px] text-red-300/80">Not answered</p>
                        )}
                    </div>
                    <p className="text-[13px] text-white/60 leading-relaxed">{q.explanation}</p>
                    {q.sources?.length > 0 && (
                        <details className="mt-3 group">
                            <summary className="text-[12px] text-brand-secondary/80 cursor-pointer inline-flex items-center gap-1.5 select-none">
                                <BookOpen className="w-3.5 h-3.5" /> From your notes ({q.sources.length})
                            </summary>
                            <div className="mt-2 space-y-2">
                                {q.sources.map((s) => (
                                    <div key={s.id} className="text-[12px] text-white/45 border-l-2 border-brand-secondary/30 pl-3">
                                        <span className="text-white/60">{s.file_name}, page {s.page_number}</span>
                                        <p className="mt-0.5 leading-relaxed">{s.excerpt}…</p>
                                    </div>
                                ))}
                            </div>
                        </details>
                    )}
                </Panel>
            ))}
        </div>
    );
}
