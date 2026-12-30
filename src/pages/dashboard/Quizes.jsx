import { useState } from "react";
import { useNavigate, Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { Brain, ChevronRight, FolderOpen, Loader2, MessageSquare, Wand2 } from "lucide-react";
import { toast } from "react-toastify";

import { useAuth } from "@/context/AuthContext";
import { fetchFolders } from "@/services/folders";
import { createQuiz, fetchQuizzes, previewPlan } from "@/services/learning";
import AdaptivePlan from "@/components/learning/AdaptivePlan";
import {
    PageShell, PageHeader, Panel, Eyebrow, Loading, ErrorNote, EmptyState,
} from "@/components/learning/ui";
import { primaryBtn, formatDate, scoreColor } from "@/components/learning/format";

const QUESTION_COUNTS = [5, 8, 10, 15];

export default function Quizes() {
    const { user } = useAuth();
    const navigate = useNavigate();
    const queryClient = useQueryClient();

    const [searchParams] = useSearchParams();
    const [pickedFolder, setFolderId] = useState(searchParams.get("folder") || "");
    const [numQuestions, setNumQuestions] = useState(8);

    const { data: folders = [], isLoading: foldersLoading } = useQuery({
        queryKey: ["folders", user?.id],
        queryFn: () => fetchFolders(user.id),
        enabled: Boolean(user?.id),
    });
    const folderId = pickedFolder || (folders[0] ? String(folders[0].id) : "");


    const plan = useQuery({
        queryKey: ["plan", folderId, numQuestions],
        queryFn: () => previewPlan(folderId, numQuestions),
        enabled: Boolean(folderId),
        staleTime: 1000 * 30,
        retry: false,
    });

    const quizzes = useQuery({ queryKey: ["quizzes"], queryFn: fetchQuizzes });

    const generate = useMutation({
        mutationFn: () => createQuiz({ folderId, numQuestions }),
        onSuccess: (quiz) => {
            queryClient.invalidateQueries({ queryKey: ["quizzes"] });
            navigate(`/quizes/${quiz.id}`);
        },
        onError: (err) => toast.error(err.message),
    });

    return (
        <PageShell wide>
            <PageHeader
                eyebrow="Adaptive quizzes"
                title="Practice that adapts to you"
                subtitle="Every quiz is written from your own course material and tuned to your progress: more questions on the topics you're weaker in, harder questions where you're strong."
                action={
                    <Link to="/tutor" className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-brand-secondary hover:gap-2.5 transition-all">
                        <MessageSquare className="w-4 h-4" /> Ask the tutor instead
                    </Link>
                }
            />

            <div className="grid grid-cols-1 lg:grid-cols-[1.1fr_1fr] gap-8">
                {/* Generator */}
                <div>
                    <Eyebrow>New quiz</Eyebrow>
                    <Panel className="p-5">
                        {foldersLoading ? (
                            <Loading text="Loading folders…" />
                        ) : folders.length === 0 ? (
                            <EmptyState
                                icon={FolderOpen}
                                title="No course material yet"
                                text="Create a folder and upload your notes (PDF, DOCX or PPTX). Quizzes are generated from them."
                                action={<Link to="/myfolders" className={primaryBtn}>Go to folders</Link>}
                            />
                        ) : (
                            <>
                                <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-4 mb-5">
                                    <label className="block">
                                        <span className="text-[12px] text-white/45 mb-1.5 block">Course folder</span>
                                        <select
                                            value={folderId}
                                            onChange={(e) => setFolderId(e.target.value)}
                                            className="w-full bg-[#0f1e35] border border-white/10 focus:border-brand-secondary/40 rounded-lg px-3 py-2.5 text-[13px] text-white outline-none"
                                        >
                                            {folders.map((f) => (
                                                <option key={f.id} value={f.id}>{f.name}</option>
                                            ))}
                                        </select>
                                    </label>
                                    <div>
                                        <span className="text-[12px] text-white/45 mb-1.5 block">Questions</span>
                                        <div className="flex gap-1 bg-[#0f1e35] border border-white/10 rounded-lg p-1">
                                            {QUESTION_COUNTS.map((n) => (
                                                <button
                                                    key={n}
                                                    onClick={() => setNumQuestions(n)}
                                                    className={`px-3 py-1.5 rounded-md text-[12.5px] font-medium transition cursor-pointer ${
                                                        numQuestions === n
                                                            ? "bg-brand-secondary text-[#12233d]"
                                                            : "text-white/55 hover:text-white"
                                                    }`}
                                                >
                                                    {n}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                </div>

                                <p className="text-[12px] font-semibold text-white/70 mb-2">What this quiz will focus on</p>
                                {plan.isLoading ? (
                                    <Loading text="Reading your material and checking your progress…" />
                                ) : plan.isError ? (
                                    <ErrorNote error={plan.error} />
                                ) : (
                                    <AdaptivePlan plan={plan.data?.plan} reason={plan.data?.plan_reason} />
                                )}

                                <button
                                    onClick={() => generate.mutate()}
                                    disabled={!folderId || generate.isPending || plan.isError}
                                    className={`${primaryBtn} w-full mt-5`}
                                >
                                    {generate.isPending ? (
                                        <><Loader2 className="w-4 h-4 animate-spin" /> Writing your quiz…</>
                                    ) : (
                                        <><Wand2 className="w-4 h-4" /> Generate adaptive quiz</>
                                    )}
                                </button>
                            </>
                        )}
                    </Panel>
                </div>

                {/* History */}
                <div>
                    <Eyebrow>Your quizzes</Eyebrow>
                    <Panel className="divide-y divide-white/6">
                        {quizzes.isLoading ? (
                            <Loading />
                        ) : quizzes.isError ? (
                            <div className="p-4"><ErrorNote error={quizzes.error} /></div>
                        ) : quizzes.data.length === 0 ? (
                            <EmptyState icon={Brain} title="No quizzes yet" text="Your first quiz checks every topic, then each new quiz adapts to your results." />
                        ) : (
                            quizzes.data.map((q, i) => (
                                <motion.button
                                    key={q.id}
                                    initial={{ opacity: 0 }}
                                    animate={{ opacity: 1 }}
                                    transition={{ delay: Math.min(i, 10) * 0.03 }}
                                    onClick={() => navigate(`/quizes/${q.id}`)}
                                    className="w-full text-left flex items-center gap-4 px-4 py-3.5 hover:bg-white/3 transition-colors cursor-pointer group"
                                >
                                    <div className="w-1 self-stretch rounded-full bg-brand-secondary/40 group-hover:bg-brand-secondary transition-colors shrink-0" />
                                    <div className="flex-1 min-w-0">
                                        <p className="text-[13.5px] font-medium text-white/90 truncate">{q.title}</p>
                                        <p className="text-[11.5px] text-white/40 truncate">
                                            {q.folder_name} · {q.num_questions} questions · {formatDate(q.created_at)}
                                            {q.source === "tutor_chat" && " · from tutor"}{q.source === "file_viewer" && " · from a file"}
                                        </p>
                                    </div>
                                    {q.status === "completed" ? (
                                        <span className={`text-[15px] font-bold ${scoreColor(q.percent)}`}>
                                            {Math.round(q.percent)}%
                                        </span>
                                    ) : (
                                        <span className="text-[11px] px-2 py-0.5 rounded-md bg-brand-secondary/10 text-brand-secondary border border-brand-secondary/20">
                                            Continue
                                        </span>
                                    )}
                                    <ChevronRight className="w-3.5 h-3.5 text-white/25 shrink-0" />
                                </motion.button>
                            ))
                        )}
                    </Panel>
                </div>
            </div>
        </PageShell>
    );
}
