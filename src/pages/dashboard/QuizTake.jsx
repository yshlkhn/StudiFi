import { useState } from "react";
import { useNavigate, useParams, Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import { ArrowLeft, ArrowRight, Loader2, RotateCcw, Send, TrendingDown, TrendingUp } from "lucide-react";
import { toast } from "react-toastify";

import { createQuiz, fetchQuiz, submitQuiz } from "@/services/learning";
import QuizReview from "@/components/learning/QuizReview";
import { topicChangesFromQuestions } from "@/components/learning/format";
import AdaptivePlan from "@/components/learning/AdaptivePlan";
import {
    PageShell, PageHeader, Panel, Eyebrow, Loading, ErrorNote, DifficultyBadge, MasteryBar,
} from "@/components/learning/ui";
import { masteryLabel, primaryBtn, ghostBtn, scoreColor } from "@/components/learning/format";

export default function QuizTake() {
    const { id } = useParams();
    const navigate = useNavigate();
    const queryClient = useQueryClient();

    const [answers, setAnswers] = useState({});
    const [current, setCurrent] = useState(0);
    const [result, setResult] = useState(null);

    const quizQuery = useQuery({ queryKey: ["quiz", id], queryFn: () => fetchQuiz(id), staleTime: 0 });

    const submit = useMutation({
        mutationFn: () => submitQuiz(id, answers),
        onSuccess: (data) => {
            setResult(data);
            queryClient.setQueryData(["quiz", id], data);
            queryClient.invalidateQueries({ queryKey: ["quizzes"] });
            queryClient.invalidateQueries({ queryKey: ["progress"] });
            queryClient.invalidateQueries({ queryKey: ["plan"] });
            document.querySelector("main")?.scrollTo({ top: 0, behavior: "smooth" });
        },
        onError: (err) => toast.error(err.message),
    });

    const next = useMutation({
        mutationFn: (quiz) => createQuiz({ folderId: quiz.folder_id, numQuestions: quiz.num_questions }),
        onSuccess: (quiz) => {
            setResult(null);
            setAnswers({});
            setCurrent(0);
            queryClient.invalidateQueries({ queryKey: ["quizzes"] });
            navigate(`/quizes/${quiz.id}`);
        },
        onError: (err) => toast.error(err.message),
    });

    if (quizQuery.isLoading) return <PageShell><Loading text="Loading quiz…" /></PageShell>;
    if (quizQuery.isError) return <PageShell><ErrorNote error={quizQuery.error} /></PageShell>;

    const quiz = quizQuery.data;

    // ------------------------------------------------------------ results
    if (quiz.status === "completed") {
        const changes = result?.topic_changes || topicChangesFromQuestions(quiz.questions);
        return (
            <PageShell>
                <Link to="/quizes" className="inline-flex items-center gap-1.5 text-[12.5px] text-white/45 hover:text-white mb-4">
                    <ArrowLeft className="w-3.5 h-3.5" /> All quizzes
                </Link>
                <PageHeader
                    eyebrow={`${quiz.folder_name} · results`}
                    title={quiz.title}
                    subtitle={result?.advice}
                    action={
                        <div className="text-right">
                            <p className={`text-[40px] font-extrabold leading-none ${scoreColor(quiz.percent)}`}>
                                {Math.round(quiz.percent)}%
                            </p>
                            <p className="text-[12px] text-white/45 mt-1">
                                {quiz.score} of {quiz.questions.length} correct
                            </p>
                        </div>
                    }
                />

                {changes.length > 0 && (
                    <div className="mb-8">
                        <Eyebrow>How your mastery changed</Eyebrow>
                        <Panel className="divide-y divide-white/6">
                            {changes.map((c) => {
                                const delta = Math.round((c.after - c.before) * 100);
                                const up = delta >= 0;
                                return (
                                    <div key={c.topic} className="px-4 py-3">
                                        <div className="flex items-center justify-between mb-1.5 gap-3">
                                            <p className="text-[13px] text-white/85 truncate">{c.topic}</p>
                                            <span className={`inline-flex items-center gap-1 text-[12px] font-semibold ${up ? "text-emerald-300" : "text-red-300"}`}>
                                                {up ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
                                                {up ? "+" : ""}{delta} pts
                                                <span className="text-white/40 font-normal ml-1">
                                                    {Math.round(c.after * 100)}% · {masteryLabel(c.after)}
                                                </span>
                                            </span>
                                        </div>
                                        <MasteryBar value={c.after} before={c.before} />
                                    </div>
                                );
                            })}
                        </Panel>
                    </div>
                )}

                <div className="flex flex-wrap gap-3 mb-8">
                    <button onClick={() => next.mutate(quiz)} disabled={next.isPending} className={primaryBtn}>
                        {next.isPending ? <><Loader2 className="w-4 h-4 animate-spin" /> Writing your next quiz…</>
                            : <><RotateCcw className="w-4 h-4" /> Next adaptive quiz</>}
                    </button>
                    <Link to="/tutor" className={ghostBtn}>Ask the tutor about my mistakes</Link>
                </div>

                <Eyebrow>Review answers</Eyebrow>
                <QuizReview questions={quiz.questions} />
            </PageShell>
        );
    }

    // ------------------------------------------------------------ taking
    const q = quiz.questions[current];
    const answered = Object.keys(answers).length;
    const total = quiz.questions.length;
    const isLast = current === total - 1;

    return (
        <PageShell>
            <Link to="/quizes" className="inline-flex items-center gap-1.5 text-[12.5px] text-white/45 hover:text-white mb-4">
                <ArrowLeft className="w-3.5 h-3.5" /> All quizzes
            </Link>
            <PageHeader eyebrow={quiz.folder_name} title={quiz.title} />

            <details className="mb-6">
                <summary className="text-[12.5px] text-brand-secondary/80 cursor-pointer select-none">
                    Why these questions?
                </summary>
                <div className="mt-3">
                    <AdaptivePlan plan={quiz.adaptive_plan} reason={quiz.plan_reason} />
                </div>
            </details>

            {/* progress */}
            <div className="flex items-center gap-3 mb-4">
                <div className="flex-1 flex gap-1">
                    {quiz.questions.map((qq, i) => (
                        <button
                            key={qq.id}
                            onClick={() => setCurrent(i)}
                            aria-label={`Question ${i + 1}`}
                            className={`h-1.5 flex-1 rounded-full transition cursor-pointer ${
                                i === current ? "bg-brand-secondary" : answers[qq.id] != null ? "bg-brand-secondary/45" : "bg-white/10"
                            }`}
                        />
                    ))}
                </div>
                <span className="text-[12px] text-white/45 shrink-0">{answered}/{total} answered</span>
            </div>

            <AnimatePresence mode="wait">
                <motion.div
                    key={q.id}
                    initial={{ opacity: 0, x: 20 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -20 }}
                    transition={{ duration: 0.2 }}
                >
                    <Panel className="p-6">
                        <div className="flex items-center gap-2 mb-3">
                            <span className="text-[12px] text-white/40">Question {current + 1} of {total}</span>
                            <span className="text-[12px] text-white/25">·</span>
                            <span className="text-[12px] text-white/60">{q.topic}</span>
                            <DifficultyBadge level={q.difficulty} />
                        </div>
                        <p className="text-[16px] text-white font-semibold leading-relaxed mb-5">{q.question}</p>
                        <div className="space-y-2">
                            {q.options.map((opt, idx) => {
                                const selected = answers[q.id] === idx;
                                return (
                                    <button
                                        key={idx}
                                        onClick={() => setAnswers((a) => ({ ...a, [q.id]: idx }))}
                                        className={`w-full text-left text-[13.5px] px-4 py-3 rounded-lg border transition cursor-pointer ${
                                            selected
                                                ? "border-brand-secondary/60 bg-brand-secondary/10 text-white"
                                                : "border-white/10 text-white/70 hover:border-white/25 hover:text-white"
                                        }`}
                                    >
                                        <span className={`font-semibold mr-2.5 ${selected ? "text-brand-secondary" : "text-white/40"}`}>
                                            {String.fromCharCode(65 + idx)}.
                                        </span>
                                        {opt}
                                    </button>
                                );
                            })}
                        </div>
                    </Panel>
                </motion.div>
            </AnimatePresence>

            <div className="flex justify-between mt-5 gap-3">
                <button onClick={() => setCurrent((c) => Math.max(0, c - 1))} disabled={current === 0} className={ghostBtn}>
                    <ArrowLeft className="w-4 h-4" /> Previous
                </button>
                {isLast ? (
                    <button
                        onClick={() => submit.mutate()}
                        disabled={submit.isPending || answered === 0}
                        className={primaryBtn}
                        title={answered < total ? "Unanswered questions count as wrong" : undefined}
                    >
                        {submit.isPending ? <><Loader2 className="w-4 h-4 animate-spin" /> Grading…</>
                            : <><Send className="w-4 h-4" /> Submit quiz{answered < total ? ` (${total - answered} unanswered)` : ""}</>}
                    </button>
                ) : (
                    <button onClick={() => setCurrent((c) => Math.min(total - 1, c + 1))} className={primaryBtn}>
                        Next <ArrowRight className="w-4 h-4" />
                    </button>
                )}
            </div>
        </PageShell>
    );
}
