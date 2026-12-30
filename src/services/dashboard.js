import { supabase } from "@/lib/supabaseClient";

/*
 * Everything the student dashboard shows, read straight from Supabase (row level security
 * limits every query to the signed-in student's own rows). It doesn't need the Python
 * backend, so the dashboard keeps working even when the backend is stopped.
 */

const DAY = 24 * 60 * 60 * 1000;

/** Supabase may return timestamps with or without a time zone; treat bare ones as UTC. */
export function toDate(value) {
    if (!value) return null;
    const s = String(value);
    return new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s}Z`);
}

const dayKey = (d) => d.toISOString().slice(0, 10);

// Learning tables come from the adaptive-learning migration; if it hasn't run yet,
// show the rest of the dashboard instead of failing.
async function optional(query) {
    const { data, error } = await query;
    if (error) {
        console.warn("Dashboard: optional query failed:", error.message);
        return [];
    }
    return data || [];
}

async function required(query) {
    const { data, error } = await query;
    if (error) throw error;
    return data || [];
}

function studyStreak(activityDates) {
    const days = new Set(activityDates.filter(Boolean).map(dayKey));
    let streak = 0;
    let cursor = new Date();
    // today without activity yet doesn't break a streak that ran until yesterday
    if (!days.has(dayKey(cursor))) cursor = new Date(cursor.getTime() - DAY);
    while (days.has(dayKey(cursor))) {
        streak += 1;
        cursor = new Date(cursor.getTime() - DAY);
    }
    return streak;
}

export async function fetchDashboard(userId) {
    const [folders, files, quizzes, mastery] = await Promise.all([
        required(supabase.from("folders").select("id, name, created_at")
            .eq("user_id", userId).order("created_at", { ascending: false })),
        required(supabase.from("files").select("*")
            .eq("user_id", userId).order("created_at", { ascending: false })),
        optional(supabase.from("quizzes")
            .select("id, title, status, score, percent, num_questions, folder_id, created_at, completed_at")
            .eq("user_id", userId).order("created_at", { ascending: false }).limit(200)),
        optional(supabase.from("topic_mastery")
            .select("topic, folder_id, mastery, attempts, correct, last_seen_at")
            .eq("user_id", userId)),
    ]);

    const now = Date.now();
    const weekAgo = now - 7 * DAY;
    const folderName = Object.fromEntries(folders.map((f) => [String(f.id), f.name]));
    const completed = quizzes.filter((q) => q.status === "completed");
    const completedThisWeek = completed.filter((q) => toDate(q.completed_at)?.getTime() >= weekAgo);

    // ---- stat rail
    const filesThisWeek = files.filter((f) => toDate(f.created_at)?.getTime() >= weekAgo).length;
    const indexed = files.filter((f) => f.index_status === "ready").length;
    const avgScore = completed.length
        ? Math.round(completed.reduce((sum, q) => sum + Number(q.percent || 0), 0) / completed.length)
        : null;
    const streak = studyStreak([
        ...files.map((f) => toDate(f.created_at)),
        ...completed.map((q) => toDate(q.completed_at)),
    ]);

    // ---- mastery
    const masteryRows = mastery.map((m) => ({ ...m, mastery: Number(m.mastery) }));
    const overallMastery = masteryRows.length
        ? masteryRows.reduce((sum, m) => sum + m.mastery, 0) / masteryRows.length
        : null;
    const byFolder = {};
    for (const m of masteryRows) {
        const key = String(m.folder_id);
        (byFolder[key] ||= []).push(m.mastery);
    }
    const weakestTopics = [...masteryRows]
        .sort((a, b) => a.mastery - b.mastery)
        .slice(0, 5)
        .map((m) => ({
            topic: m.topic,
            folderId: String(m.folder_id),
            folderName: folderName[String(m.folder_id)] || "",
            mastery: Math.round(m.mastery * 100),
        }));

    // ---- recent folders with document counts and mastery progress
    const docsPerFolder = {};
    for (const f of files) docsPerFolder[String(f.folder_id)] = (docsPerFolder[String(f.folder_id)] || 0) + 1;
    const recentFolders = folders.slice(0, 4).map((f) => {
        const values = byFolder[String(f.id)] || [];
        return {
            id: f.id,
            name: f.name,
            created_at: f.created_at,
            docs: docsPerFolder[String(f.id)] || 0,
            progress: values.length ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 100) : 0,
            tested: values.length > 0,
        };
    });

    // ---- quiz score per day, last 7 days
    const trend = [];
    for (let i = 6; i >= 0; i--) {
        const d = new Date(now - i * DAY);
        const key = dayKey(d);
        const dayQuizzes = completed.filter((q) => q.completed_at && dayKey(toDate(q.completed_at)) === key);
        trend.push({
            day: d.toLocaleDateString(undefined, { weekday: "short" }),
            score: dayQuizzes.length
                ? Math.round(dayQuizzes.reduce((s, q) => s + Number(q.percent || 0), 0) / dayQuizzes.length)
                : null,
            quizzes: dayQuizzes.length,
        });
    }

    // ---- recent activity feed
    const activity = [
        ...files.slice(0, 10).map((f) => ({
            text: `Uploaded “${f.name}”${folderName[String(f.folder_id)] ? ` to ${folderName[String(f.folder_id)]}` : ""}`,
            at: toDate(f.created_at),
            flag: false,
        })),
        ...quizzes.slice(0, 10).map((q) => q.status === "completed"
            ? {
                text: `Scored ${q.score}/${q.num_questions} on “${q.title}”${Number(q.percent) < 50 ? " – review recommended" : ""}`,
                at: toDate(q.completed_at || q.created_at),
                flag: Number(q.percent) < 50,
                href: `/quizes/${q.id}`,
            }
            : {
                text: `Started “${q.title}” (not finished yet)`,
                at: toDate(q.created_at),
                flag: false,
                href: `/quizes/${q.id}`,
            }),
    ]
        .filter((a) => a.at)
        .sort((a, b) => b.at - a.at)
        .slice(0, 5);

    return {
        stats: {
            documents: files.length,
            filesThisWeek,
            indexed,
            folders: folders.length,
            quizzesCompleted: completed.length,
            avgScore,
            streak,
        },
        week: {
            quizzes: completedThisWeek.length,
            questions: completedThisWeek.reduce((s, q) => s + Number(q.num_questions || 0), 0),
        },
        overallMastery,
        weakestTopics,
        recentFolders,
        trend,
        hasTrend: trend.some((t) => t.score != null),
        activity,
        unfinishedQuiz: quizzes.find((q) => q.status === "in_progress") || null,
    };
}
