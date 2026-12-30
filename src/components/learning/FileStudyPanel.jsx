import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
    Brain, ChevronRight, FileText, Loader2, MessageSquare, RefreshCw, Send, Sparkles, Wand2,
} from "lucide-react";
import { toast } from "react-toastify";

import { createFileQuiz, fetchChatHistory, fetchFileStudy, fetchQuizzes, summarizeFile, tutorChat } from "@/services/learning";
import { primaryBtn, formatDate, scoreColor } from "@/components/learning/format";

const TABS = [
    { id: "chat", label: "Chat", icon: MessageSquare },
    { id: "summary", label: "Summary", icon: FileText },
    { id: "quiz", label: "Quiz", icon: Brain },
];

const SUGGESTIONS = [
    "Explain the main idea of this document simply",
    "What are the most important definitions here?",
    "Give me an example of the hardest concept",
];

/** Page chip that scrolls the PDF to that page. */
function PageChip({ page, onJump }) {
    if (!page) return null;
    return (
        <button
            type="button"
            onClick={() => onJump?.(page)}
            className="inline-flex items-center text-[10.5px] font-semibold text-brand-secondary bg-brand-secondary/10 hover:bg-brand-secondary/20 rounded px-1.5 py-0.5 mx-0.5 align-baseline cursor-pointer transition"
            title={`Go to page ${page}`}
        >
            p.{page}
        </button>
    );
}

/** The reply text, with [chunk id] citations turned into clickable page chips. */
function Reply({ text, pages, onJump }) {
    const parts = text.split(/(\[\d+\])/g);
    return (
        <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-white/85 wrap-break-word">
            {parts.map((p, i) => {
                const m = p.match(/^\[(\d+)\]$/);
                if (!m) return <span key={i}>{p}</span>;
                const page = pages[m[1]];
                return page ? <PageChip key={i} page={page} onJump={onJump} /> : null;
            })}
        </p>
    );
}

function ChatTab({ file, onJump }) {
    const queryClient = useQueryClient();
    const [messages, setMessages] = useState([]);
    const [input, setInput] = useState("");
    const bottomRef = useRef(null);
    const [historyReady, setHistoryReady] = useState(false);

    // load this student's saved conversation about this file
    useEffect(() => {
        let active = true;
        setMessages([]); // the panel stays mounted when another file is opened
        setHistoryReady(false);
        fetchChatHistory({ fileId: file.id })
            .then((rows) => {
                if (!active) return;
                const saved = rows.map((m) => ({
                    role: m.role,
                    content: m.content,
                    quiz: m.quiz || null,
                    // rebuild {chunk id: page} so the [12] citations become clickable page chips again
                    pages: Object.fromEntries((m.sources || []).map((s) => [String(s.id), s.page_number])),
                }));
                setMessages((cur) => [...saved, ...cur]);
            })
            .catch(() => { }) // no saved history (or backend offline): start empty as before
            .finally(() => active && setHistoryReady(true));
        return () => { active = false; };
    }, [file.id]);

    useEffect(() => {
        bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }, [messages]);

    const chat = useMutation({
        mutationFn: (message) => tutorChat({
            fileId: file.id,
            message,
            history: messages.map(({ role, content }) => ({ role, content })),
        }),
        onSuccess: (res) => {
            const pages = Object.fromEntries((res.sources || []).map((s) => [String(s.id), s.page_number]));
            setMessages((m) => [...m, { role: "assistant", content: res.reply, quiz: res.quiz, pages }]);
            if (res.quiz) queryClient.invalidateQueries({ queryKey: ["quizzes"] });
        },
        onError: (err) => {
            setMessages((m) => [...m, { role: "assistant", content: err.message, error: true, pages: {} }]);
        },
    });

    const send = (text) => {
        const message = text.trim();
        if (!message || chat.isPending) return;
        setMessages((m) => [...m, { role: "user", content: message }]);
        setInput("");
        chat.mutate(message);
    };

    return (
        <div className="flex flex-col h-full min-h-0">
            <div className="flex-1 min-h-0 overflow-y-auto pr-1 space-y-3">
                {messages.length === 0 && historyReady && (
                    <div className="pt-2">
                        <p className="text-[12.5px] text-white/50 mb-3 leading-relaxed">
                            Ask anything about <span className="text-white/80">{file.name}</span>. Answers come only
                            from this document, with page links. Say “quiz me” for a quick quiz.
                        </p>
                        <div className="space-y-2">
                            {SUGGESTIONS.map((s) => (
                                <button
                                    key={s}
                                    onClick={() => send(s)}
                                    className="w-full text-left text-[12.5px] text-white/70 border border-white/10 hover:border-brand-secondary/40 hover:text-white rounded-lg px-3 py-2 transition cursor-pointer"
                                >
                                    {s}
                                </button>
                            ))}
                        </div>
                    </div>
                )}
                {messages.map((m, i) => (
                    m.role === "user" ? (
                        <div key={i} className="flex justify-end">
                            <p className="max-w-[85%] bg-brand-secondary/15 border border-brand-secondary/25 text-white/90 text-[13px] rounded-xl rounded-br-sm px-3 py-2 whitespace-pre-wrap wrap-break-word">
                                {m.content}
                            </p>
                        </div>
                    ) : (
                        <div key={i} className={`rounded-xl rounded-bl-sm px-3 py-2.5 border ${m.error ? "border-red-400/30 bg-red-500/5" : "border-white/8 bg-white/3"}`}>
                            {m.error
                                ? <p className="text-[12.5px] text-red-300">{m.content}</p>
                                : <Reply text={m.content} pages={m.pages} onJump={onJump} />}
                            {m.quiz && (
                                <Link
                                    to={`/quizes/${m.quiz.id}`}
                                    className="mt-2.5 flex items-center gap-2.5 rounded-lg border border-brand-secondary/30 bg-brand-secondary/8 px-3 py-2 hover:bg-brand-secondary/15 transition"
                                >
                                    <Brain className="w-4 h-4 text-brand-secondary shrink-0" />
                                    <span className="min-w-0 flex-1">
                                        <span className="block text-[12.5px] font-semibold text-white truncate">{m.quiz.title}</span>
                                        <span className="block text-[11px] text-white/45">{m.quiz.num_questions} questions · start quiz</span>
                                    </span>
                                    <ChevronRight className="w-4 h-4 text-white/40" />
                                </Link>
                            )}
                        </div>
                    )
                ))}
                {chat.isPending && (
                    <div className="flex items-center gap-2 text-[12px] text-white/45 px-1">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" /> Reading your notes…
                    </div>
                )}
                <div ref={bottomRef} />
            </div>
            <form
                onSubmit={(e) => { e.preventDefault(); send(input); }}
                className="mt-3 flex items-end gap-2 bg-[#0f1e35] border border-white/10 focus-within:border-brand-secondary/40 rounded-lg px-3 py-2 transition-colors"
            >
                <textarea
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(input); }
                    }}
                    rows={2}
                    placeholder="Ask about this file…"
                    className="flex-1 resize-none bg-transparent outline-none text-[13px] text-white placeholder:text-white/30"
                />
                <button
                    type="submit"
                    disabled={!input.trim() || chat.isPending}
                    aria-label="Send"
                    className="p-2 rounded-md bg-brand-secondary text-[#12233d] shrink-0 disabled:opacity-40 cursor-pointer"
                >
                    <Send className="w-3.5 h-3.5" />
                </button>
            </form>
        </div>
    );
}

function SummaryTab({ file, study, onJump }) {
    const queryClient = useQueryClient();
    const summarize = useMutation({
        mutationFn: (refresh) => summarizeFile(file.id, refresh),
        onSuccess: (res) => {
            queryClient.setQueryData(["fileStudy", file.id], (old) => ({
                ...(old || {}), summary: res.summary, summary_at: res.summary_at, index_status: "ready",
            }));
        },
        onError: (err) => toast.error(err.message),
    });
    const summary = study?.summary;

    if (!summary) {
        return (
            <div className="flex flex-col items-center justify-center text-center h-full px-4">
                <Sparkles className="w-8 h-8 text-brand-secondary/70 mb-3" />
                <p className="text-[13.5px] text-white/80 mb-1">Summarise this document</p>
                <p className="text-[12px] text-white/45 mb-5 leading-relaxed">
                    Get an overview, the key points of each part with page links, the key terms and a few
                    self-test questions.
                </p>
                <button className={primaryBtn} onClick={() => summarize.mutate(false)} disabled={summarize.isPending}>
                    {summarize.isPending
                        ? <><Loader2 className="w-4 h-4 animate-spin" /> Summarising…</>
                        : <><Wand2 className="w-4 h-4" /> Generate summary</>}
                </button>
                {summarize.isPending && (
                    <p className="text-[11.5px] text-white/35 mt-3">This takes 10 to 30 seconds for a long file.</p>
                )}
            </div>
        );
    }

    return (
        <div className="h-full overflow-y-auto pr-1">
            <div className="flex items-start justify-between gap-3 mb-2">
                <h3 className="text-[15px] font-semibold text-white leading-snug">{summary.title}</h3>
                <button
                    onClick={() => summarize.mutate(true)}
                    disabled={summarize.isPending}
                    title="Write a new summary"
                    className="p-1.5 rounded-md text-white/45 hover:text-white hover:bg-white/5 transition shrink-0 cursor-pointer disabled:opacity-40"
                >
                    <RefreshCw className={`w-3.5 h-3.5 ${summarize.isPending ? "animate-spin" : ""}`} />
                </button>
            </div>
            <p className="text-[13px] text-white/70 leading-relaxed mb-5">{summary.overview}</p>

            {summary.sections.map((sec, i) => (
                <div key={i} className="mb-4">
                    <p className="text-[12.5px] font-semibold text-brand-secondary mb-1.5">
                        {sec.heading}
                        {sec.pages?.slice(0, 3).map((p) => <PageChip key={p} page={p} onJump={onJump} />)}
                    </p>
                    <ul className="space-y-1">
                        {sec.points.map((pt, j) => (
                            <li key={j} className="text-[12.5px] text-white/75 leading-relaxed flex gap-2">
                                <span className="w-1 h-1 rounded-full bg-white/40 mt-2 shrink-0" />
                                <span>{pt}</span>
                            </li>
                        ))}
                    </ul>
                </div>
            ))}

            {summary.key_terms?.length > 0 && (
                <div className="mt-5 pt-4 border-t border-white/8">
                    <p className="text-[11px] font-semibold tracking-[0.14em] uppercase text-white/40 mb-2">Key terms</p>
                    <dl className="space-y-2">
                        {summary.key_terms.map((t, i) => (
                            <div key={i}>
                                <dt className="text-[12.5px] font-semibold text-white/90">{t.term}</dt>
                                <dd className="text-[12px] text-white/60 leading-relaxed">{t.definition}</dd>
                            </div>
                        ))}
                    </dl>
                </div>
            )}

            {summary.review_questions?.length > 0 && (
                <div className="mt-5 pt-4 border-t border-white/8 pb-2">
                    <p className="text-[11px] font-semibold tracking-[0.14em] uppercase text-white/40 mb-2">Test yourself</p>
                    <ol className="list-decimal list-inside space-y-1">
                        {summary.review_questions.map((q, i) => (
                            <li key={i} className="text-[12.5px] text-white/70 leading-relaxed">{q}</li>
                        ))}
                    </ol>
                </div>
            )}
        </div>
    );
}

function QuizTab({ file }) {
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const [numQuestions, setNumQuestions] = useState(5);
    const { data: quizzes = [] } = useQuery({ queryKey: ["quizzes"], queryFn: fetchQuizzes });
    const fileQuizzes = quizzes.filter((q) => String(q.file_id) === String(file.id));

    const create = useMutation({
        mutationFn: () => createFileQuiz({ fileId: file.id, numQuestions }),
        onSuccess: (quiz) => {
            queryClient.invalidateQueries({ queryKey: ["quizzes"] });
            navigate(`/quizes/${quiz.id}`);
        },
        onError: (err) => toast.error(err.message),
    });

    return (
        <div className="h-full overflow-y-auto pr-1">
            <p className="text-[12.5px] text-white/55 leading-relaxed mb-4">
                Make a quiz from <span className="text-white/85">{file.name}</span> only. It adapts to you:
                topics you've struggled with get more and easier questions, and topics you know well get harder ones.
            </p>
            <p className="text-[11px] font-semibold tracking-[0.14em] uppercase text-white/40 mb-2">Questions</p>
            <div className="grid grid-cols-4 gap-2 mb-4">
                {[3, 5, 8, 10].map((n) => (
                    <button
                        key={n}
                        onClick={() => setNumQuestions(n)}
                        className={`py-2 rounded-lg text-[13px] font-semibold border transition cursor-pointer ${numQuestions === n
                            ? "bg-brand-secondary text-[#12233d] border-brand-secondary"
                            : "border-white/10 text-white/70 hover:border-white/25"}`}
                    >
                        {n}
                    </button>
                ))}
            </div>
            <button className={`${primaryBtn} w-full`} onClick={() => create.mutate()} disabled={create.isPending}>
                {create.isPending
                    ? <><Loader2 className="w-4 h-4 animate-spin" /> Writing your quiz…</>
                    : <><Wand2 className="w-4 h-4" /> Create quiz from this file</>}
            </button>
            {create.isPending && (
                <p className="text-[11.5px] text-white/35 mt-2 text-center">Usually 10 to 30 seconds.</p>
            )}

            <p className="text-[11px] font-semibold tracking-[0.14em] uppercase text-white/40 mt-7 mb-2">
                Quizzes from this file
            </p>
            {fileQuizzes.length === 0 ? (
                <p className="text-[12.5px] text-white/40">None yet.</p>
            ) : (
                <div className="divide-y divide-white/6 border border-white/8 rounded-lg">
                    {fileQuizzes.map((q) => (
                        <Link key={q.id} to={`/quizes/${q.id}`} className="flex items-center gap-3 px-3 py-2.5 hover:bg-white/3 transition">
                            <div className="min-w-0 flex-1">
                                <p className="text-[12.5px] text-white/85 truncate">{q.title}</p>
                                <p className="text-[11px] text-white/35">{formatDate(q.created_at)}</p>
                            </div>
                            <span className={`text-[12px] font-semibold ${scoreColor(q.percent)}`}>
                                {q.status === "completed" ? `${Math.round(q.percent)}%` : "Start"}
                            </span>
                        </Link>
                    ))}
                </div>
            )}
        </div>
    );
}

/** Side panel of the file viewer: chat with the file, summarise it, quiz yourself on it. */
export default function FileStudyPanel({ file, onJumpToPage }) {
    const [tab, setTab] = useState("chat");
    const { data: study, error } = useQuery({
        queryKey: ["fileStudy", file.id],
        queryFn: () => fetchFileStudy(file.id),
        staleTime: 60_000,
        retry: 1,
    });

    return (
        <div className="bg-white/5 border border-white/10 rounded-xl flex flex-col h-[80vh] lg:h-[calc(80vh+49px)] min-h-105">
            <div className="flex items-center gap-1 p-1.5 border-b border-white/10" role="tablist">
                {TABS.map(({ id, label, icon: Icon }) => (
                    <button
                        key={id}
                        role="tab"
                        aria-selected={tab === id}
                        onClick={() => setTab(id)}
                        className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg text-[12.5px] font-semibold transition cursor-pointer ${tab === id
                            ? "bg-brand-secondary/15 text-brand-secondary"
                            : "text-white/55 hover:text-white hover:bg-white/4"}`}
                    >
                        <Icon className="w-3.5 h-3.5" /> {label}
                    </button>
                ))}
            </div>
            {error && (
                <p className="mx-4 mt-3 text-[12px] text-red-300 bg-red-500/5 border border-red-400/20 rounded-lg px-3 py-2">
                    {error.message}
                </p>
            )}
            {study?.index_status === "failed" && (
                <p className="mx-4 mt-3 text-[12px] text-amber-200/90 bg-amber-500/5 border border-amber-400/20 rounded-lg px-3 py-2">
                    This file couldn't be read for AI features: {study.index_error || "no text found"}.
                </p>
            )}
            <div className="flex-1 min-h-0 p-4">
                {/* keep the chat mounted so switching tabs doesn't lose the conversation */}
                <div className={tab === "chat" ? "h-full" : "hidden"}><ChatTab file={file} onJump={onJumpToPage} /></div>
                {tab === "summary" && <SummaryTab file={file} study={study} onJump={onJumpToPage} />}
                {tab === "quiz" && <QuizTab file={file} />}
            </div>
        </div>
    );
}