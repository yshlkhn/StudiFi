// Plain helpers shared by the learning pages (kept out of .jsx for fast refresh).

export function masteryColor(m) {
    if (m == null) return "rgba(255,255,255,0.2)";
    if (m < 0.45) return "#c23c3a";
    if (m < 0.75) return "#efa943";
    return "#4fbf8b";
}

export function masteryLabel(m) {
    if (m == null) return "Not tested";
    if (m < 0.45) return "Needs work";
    if (m < 0.75) return "Developing";
    return "Mastered";
}

export function formatDate(value) {
    if (!value) return "—";
    const d = new Date(value);
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric" }) +
        " · " + d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

export function scoreColor(p) {
    if (p == null) return "text-white/40";
    if (p < 50) return "text-red-300";
    if (p < 75) return "text-brand-secondary";
    return "text-emerald-300";
}

export const primaryBtn =
    "inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-brand-secondary text-[#12233d] text-[13px] font-semibold hover:bg-[#f5ba65] transition disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer";

export const ghostBtn =
    "inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg border border-white/10 text-white/70 text-[13px] font-medium hover:text-white hover:border-white/20 transition cursor-pointer disabled:opacity-40";

export const tooltipStyle = {
    contentStyle: { background: "#0f1e35", border: "1px solid rgba(239,169,67,0.25)", borderRadius: 8, fontSize: 12 },
    labelStyle: { color: "#efa943" },
};


/** Per-topic mastery change derived from a completed quiz's questions. */
export function topicChangesFromQuestions(questions) {
    const map = {};
    for (const q of questions) {
        if (q.mastery_before == null) continue;
        if (!map[q.topic]) map[q.topic] = { topic: q.topic, before: q.mastery_before, after: q.mastery_after };
        map[q.topic].after = q.mastery_after;
    }
    return Object.values(map);
}
