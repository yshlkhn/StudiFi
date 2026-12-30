import { NavLink } from "react-router-dom";

const TABS = [
    { to: "/admin", label: "Overview", end: true },
    { to: "/admin/students", label: "Students" },
    { to: "/admin/quizzes", label: "Quizzes" },
];

export default function AdminNav() {
    return (
        <div className="flex gap-1 mb-8 border-b border-white/[0.07]">
            {TABS.map((t) => (
                <NavLink
                    key={t.to}
                    to={t.to}
                    end={t.end}
                    className={({ isActive }) =>
                        `px-4 py-2.5 text-[13px] font-medium border-b-2 -mb-px transition ${
                            isActive ? "border-brand-secondary text-brand-secondary" : "border-transparent text-white/50 hover:text-white"
                        }`
                    }
                >
                    {t.label}
                </NavLink>
            ))}
        </div>
    );
}
