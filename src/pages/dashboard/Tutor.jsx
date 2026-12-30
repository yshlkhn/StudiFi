import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { Bot, Brain, ChevronRight, FolderOpen, Loader2, Send } from "lucide-react";

import { useAuth } from "@/context/AuthContext";
import { fetchFolders } from "@/services/folders";
import { fetchChatHistory, tutorChat } from "@/services/learning";
import {
    PageShell, PageHeader, Panel, EmptyState, Loading,
} from "@/components/learning/ui";
import { primaryBtn } from "@/components/learning/format";

const SUGGESTIONS = [
    "Summarise the key ideas of this course",
    "Explain my weakest topic simply",
    "Quiz me on what I'm weakest at",
];

/** Render the tutor's text, turning [12] citations into small badges. */
function ReplyText({ text }) {
    const parts = text.split(/(\[\d+\])/g);
    return (
        <p className="whitespace-pre-wrap text-[13.5px] leading-relaxed text-white/85">
            {parts.map((p, i) =>
                /^\[\d+\]$/.test(p) ? (
                    <sup key={i} className="text-[10px] text-brand-secondary/80 font-semibold mx-0.5">
                        {p}
                    </sup>
                ) : (
                    <span key={i}>{p}</span>
                )
            )}
        </p>
    );
}

export default function Tutor() {
    const { user } = useAuth();
    const queryClient = useQueryClient();
    const [params] = useSearchParams();
    const [pickedFolder, setFolderId] = useState("");
    const [input, setInput] = useState(params.get("q") || "");
    const [messages, setMessages] = useState([]);
    const [historyReady, setHistoryReady] = useState(false);
    const endRef = useRef(null);

    const { data: folders = [], isLoading } = useQuery({
        queryKey: ["folders", user?.id],
        queryFn: () => fetchFolders(user.id),
        enabled: Boolean(user?.id),
    });
    const folderId = pickedFolder || (folders[0] ? String(folders[0].id) : "");

    // load this student's saved conversation for the selected course
    useEffect(() => {
        if (!folderId) return;
        let active = true;
        setHistoryReady(false);
        fetchChatHistory({ folderId })
            .then((rows) => {
                if (!active) return;
                const saved = rows.map((m) => ({
                    role: m.role, content: m.content, quiz: m.quiz || null, sources: m.sources || [],
                }));
                setMessages((cur) => [...saved, ...cur]);
            })
            .catch(() => { }) // no saved history (or backend offline): start empty as before
            .finally(() => active && setHistoryReady(true));
        return () => { active = false; };
    }, [folderId]);

    useEffect(() => {
        endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }, [messages]);

    const send = useMutation({
        mutationFn: (text) =>
            tutorChat({
                folderId,
                message: text,
                history: messages.filter((m) => !m.error).map((m) => ({ role: m.role, content: m.content })),
            }),
        onMutate: (text) => setMessages((m) => [...m, { role: "user", content: text }]),
        onSuccess: (res) => {
            setMessages((m) => [...m, { role: "assistant", content: res.reply, quiz: res.quiz, sources: res.sources }]);
            if (res.quiz) queryClient.invalidateQueries({ queryKey: ["quizzes"] });
        },
        onError: (err) => setMessages((m) => [...m, { role: "assistant", content: err.message, error: true }]),
    });

    const submit = (text) => {
        const t = (text ?? input).trim();
        if (!t || !folderId || send.isPending) return;
        setInput("");
        send.mutate(t);
    };

    return (
        <PageShell>
            <PageHeader
                eyebrow="AI tutor"
                title="Ask StudiFi"
                subtitle="Answers come from your uploaded notes, with citations. The tutor knows which topics you find hard, and can make you an adaptive quiz whenever you ask."
                action={
                    folders.length > 0 && (
                        <select
                            value={folderId}
                            onChange={(e) => {
                                setFolderId(e.target.value);
                                setMessages([]);
                            }}
                            className="bg-[#0f1e35] border border-white/10 rounded-lg px-3 py-2.5 text-[13px] text-white outline-none min-w-48"
                            aria-label="Course folder"
                        >
                            {folders.map((f) => (
                                <option key={f.id} value={f.id}>{f.name}</option>
                            ))}
                        </select>
                    )
                }
            />

            {isLoading ? (
                <Loading />
            ) : folders.length === 0 ? (
                <Panel>
                    <EmptyState
                        icon={FolderOpen}
                        title="Upload some notes first"
                        text="The tutor answers from your own course material."
                        action={<Link to="/myfolders" className={primaryBtn}>Go to folders</Link>}
                    />
                </Panel>
            ) : (
                <Panel className="flex flex-col h-[calc(100dvh-280px)] min-h-105">
                    <div className="flex-1 overflow-y-auto p-5 space-y-4">
                        {messages.length === 0 && historyReady && (
                            <div className="h-full flex flex-col items-center justify-center text-center">
                                <Bot className="w-10 h-10 text-brand-secondary/50 mb-3" />
                                <p className="text-sm text-white/60 mb-4">What would you like to study?</p>
                                <div className="flex flex-wrap justify-center gap-2">
                                    {SUGGESTIONS.map((s) => (
                                        <button
                                            key={s}
                                            onClick={() => submit(s)}
                                            className="text-[12.5px] px-3 py-1.5 rounded-full border border-white/10 text-white/65 hover:border-brand-secondary/40 hover:text-white transition cursor-pointer"
                                        >
                                            {s}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}

                        {messages.map((m, i) => (
                            <motion.div
                                key={i}
                                initial={{ opacity: 0, y: 8 }}
                                animate={{ opacity: 1, y: 0 }}
                                className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
                            >
                                <div
                                    className={`max-w-[85%] rounded-xl px-4 py-3 ${
                                        m.role === "user"
                                            ? "bg-brand-secondary/15 border border-brand-secondary/25 text-white text-[13.5px]"
                                            : m.error
                                                ? "bg-brand-accent/10 border border-brand-accent/30 text-red-300 text-[13px]"
                                                : "bg-[#0f1e35] border border-white/[0.07]"
                                    }`}
                                >
                                    {m.role === "assistant" && !m.error ? <ReplyText text={m.content} /> : m.content}

                                    {m.quiz && (
                                        <Link
                                            to={`/quizes/${m.quiz.id}`}
                                            className="mt-3 flex items-center gap-3 rounded-lg border border-brand-secondary/30 bg-brand-secondary/8 px-3.5 py-3 hover:bg-brand-secondary/12 transition group"
                                        >
                                            <Brain className="w-5 h-5 text-brand-secondary shrink-0" />
                                            <div className="flex-1 min-w-0">
                                                <p className="text-[13px] font-semibold text-white truncate">{m.quiz.title}</p>
                                                <p className="text-[11.5px] text-white/50 truncate">
                                                    {m.quiz.num_questions} questions ·{" "}
                                                    {m.quiz.plan.map((p) => `${p.topic} (${p.difficulty})`).join(", ")}
                                                </p>
                                            </div>
                                            <span className="text-[12px] font-semibold text-brand-secondary inline-flex items-center gap-1 group-hover:gap-2 transition-all">
                                                Start <ChevronRight className="w-3.5 h-3.5" />
                                            </span>
                                        </Link>
                                    )}

                                    {m.sources?.length > 0 && (
                                        <div className="mt-2.5 pt-2.5 border-t border-white/6 flex flex-wrap gap-1.5">
                                            {m.sources.map((s) => (
                                                <span
                                                    key={s.id}
                                                    title={s.excerpt}
                                                    className="text-[10.5px] px-2 py-0.5 rounded-md bg-white/5 text-white/45"
                                                >
                                                    [{s.id}] {s.file_name}, p.{s.page_number}
                                                </span>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </motion.div>
                        ))}

                        {send.isPending && (
                            <div className="flex items-center gap-2 text-[12.5px] text-white/45">
                                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Thinking with your notes…
                            </div>
                        )}
                        <div ref={endRef} />
                    </div>

                    <form
                        onSubmit={(e) => {
                            e.preventDefault();
                            submit();
                        }}
                        className="p-3 border-t border-white/[0.07]"
                    >
                        <div className="flex items-center gap-2 bg-[#0f1e35] border border-white/10 focus-within:border-brand-secondary/40 rounded-lg px-3 py-2.5 transition-colors">
                            <input
                                value={input}
                                onChange={(e) => setInput(e.target.value)}
                                autoComplete="off"
                                placeholder='Ask a question, or say "quiz me on…"'
                                className="bg-transparent outline-none text-[13px] text-white placeholder:text-white/25 w-full"
                                aria-label="Message"
                            />
                            <button
                                type="submit"
                                disabled={!input.trim() || send.isPending}
                                className="p-1.5 rounded-md bg-brand-secondary text-[#12233d] shrink-0 disabled:opacity-40 cursor-pointer"
                                aria-label="Send"
                            >
                                <Send className="w-3.5 h-3.5" />
                            </button>
                        </div>
                    </form>
                </Panel>
            )}
        </PageShell>
    );
}