import { useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { isoDate, longDate, mondayOf, monthTitle, weekdayIndex } from "../../convex/dates";
import { errorMessage } from "../lib/errors";

const WEEKDAYS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"] as const;

export function Soporte({
  year,
  month,
  readOnly = false,
  onToast,
  onError,
}: {
  year: number;
  month: number;
  readOnly?: boolean;
  onToast: (message: string) => void;
  onError: (message: string) => void;
}) {
  const board = useQuery(api.support.month, { year, month });
  const assign = useMutation(api.support.assign);
  const assignWeek = useMutation(api.support.assignWeek);
  const today = localToday();

  if (board === undefined) return <p className="text-sm text-ink-soft">Cargando el calendario de soporte…</p>;
  if (board === null) return null;
  if (!board.brian || !board.agus) {
    return (
      <section>
        <h2 className="font-display text-4xl leading-none">Soporte</h2>
        <p className="mt-3 max-w-lg text-sm leading-6 text-ink-soft">
          Este calendario es el turno entre Brian y Agus. Falta alguno de los dos en el equipo.
        </p>
      </section>
    );
  }

  const brian = board.brian;
  const agus = board.agus;
  const lead = (weekdayIndex(year, month, 1) + 6) % 7;
  const weeks = weekRows(board.days);

  function otherOf(userId: Id<"users">) {
    return userId === brian._id ? agus._id : brian._id;
  }

  function nameOf(userId: Id<"users">) {
    return userId === brian._id ? "Brian" : "Agus";
  }

  async function changeDay(date: string, userId: Id<"users">) {
    try {
      const next = otherOf(userId);
      await assign({ date, userId: next });
      onToast(`${longDate(date)} pasa a ${nameOf(next)}.`);
    } catch (caught) {
      onError(errorMessage(caught));
    }
  }

  async function changeWeek(monday: string, userId: Id<"users">) {
    try {
      const next = otherOf(userId);
      await assignWeek({ monday, userId: next });
      onToast(`La semana del ${longDate(monday)} pasa a ${nameOf(next)}.`);
    } catch (caught) {
      onError(errorMessage(caught));
    }
  }

  const todayShift = board.days.find((day) => day.date === today);

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-4xl leading-none">Soporte</h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-ink-soft">
            {monthTitle(year, month)}. El turno cambia los lunes: una semana Brian y la siguiente Agus.
            {readOnly
              ? " Estás mirando el calendario, sin modificarlo."
              : " Tocá un día, o una semana, para pasarlo al otro."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-sm font-semibold">
          <span className="rounded-full bg-peach px-3 py-1.5">{brian.name}</span>
          <span className="rounded-full bg-periwinkle px-3 py-1.5">{agus.name}</span>
        </div>
      </div>

      {todayShift?.name && (
        <p className="rounded-2xl bg-card px-4 py-3 text-sm">
          Hoy cubre <strong>{todayShift.name}</strong>
          {todayShift.holiday ? ` · feriado: ${todayShift.holiday}` : ""}.
        </p>
      )}

      <div className="rounded-3xl border border-line bg-card p-3 sm:p-4">
        <div className="grid grid-cols-7 gap-1.5">
          {WEEKDAYS.map((label) => (
            <p key={label} className="px-1 py-1 text-center text-[11px] font-semibold tracking-wide text-ink-soft uppercase">
              {label}
            </p>
          ))}
          {Array.from({ length: lead }, (_, index) => (
            <div key={`blank-${index}`} />
          ))}
          {board.days.map((day) => {
            const mine = day.userId === brian._id;
            const current = day.date === today;
            const className = `flex min-h-20 flex-col rounded-2xl px-2 py-2 text-left ${
              day.weekend ? "bg-weekend" : mine ? "bg-peach" : "bg-periwinkle"
            } ${current ? "ring-2 ring-copper" : ""}`;
            const body = (
              <>
                <span className="text-xs font-semibold tabular-nums">{day.day}</span>
                <span className="mt-1 text-sm font-semibold">{day.name}</span>
                {day.holiday && <span className="mt-auto truncate text-[10px] leading-4 text-ink-soft">{day.holiday}</span>}
                {day.changed && !day.holiday && (
                  <span className="mt-auto text-[10px] leading-4 text-ink-soft">Cambio</span>
                )}
              </>
            );
            if (readOnly || !day.userId) {
              return (
                <div key={day.date} className={className} title={day.fullName ?? undefined}>
                  {body}
                </div>
              );
            }
            return (
              <button
                key={day.date}
                type="button"
                className={className}
                title={`${day.fullName ?? day.name}. Pasar a ${nameOf(otherOf(day.userId))}`}
                onClick={() => void changeDay(day.date, day.userId as Id<"users">)}
              >
                {body}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        {weeks.map((week) => (
          <article key={week.monday} className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-card px-4 py-3">
            <div>
              <p className="text-sm font-semibold">
                {longDate(week.monday)} – {longDate(week.friday)}
              </p>
              <p className="text-xs text-ink-soft">
                {week.userId ? `Cubre ${nameOf(week.userId)}` : "La semana está repartida"}
                {week.changed ? " · hay un cambio" : ""}
              </p>
            </div>
            {!readOnly && week.userId && (
              <button
                type="button"
                className="shrink-0 text-xs font-semibold text-copper-dark"
                onClick={() => void changeWeek(week.monday, week.userId as Id<"users">)}
              >
                Pasar a {nameOf(otherOf(week.userId))}
              </button>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}

function weekRows(days: { date: string; weekend: boolean; userId: Id<"users"> | null; changed: boolean }[]) {
  const groups = new Map<string, { monday: string; friday: string; ids: Set<string>; changed: boolean }>();
  for (const day of days) {
    if (day.weekend) continue;
    const monday = mondayOf(day.date);
    const [year, month, dateDay] = monday.split("-").map(Number);
    const fridayDate = new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, (dateDay ?? 1) + 4));
    const friday = isoDate(fridayDate.getUTCFullYear(), fridayDate.getUTCMonth() + 1, fridayDate.getUTCDate());
    const group = groups.get(monday) ?? { monday, friday, ids: new Set<string>(), changed: false };
    if (day.userId) group.ids.add(day.userId);
    if (day.changed) group.changed = true;
    groups.set(monday, group);
  }
  return [...groups.values()].map((group) => ({
    monday: group.monday,
    friday: group.friday,
    userId: group.ids.size === 1 ? ([...group.ids][0] as Id<"users">) : null,
    changed: group.changed,
  }));
}

function localToday() {
  const now = new Date();
  return isoDate(now.getFullYear(), now.getMonth() + 1, now.getDate());
}
