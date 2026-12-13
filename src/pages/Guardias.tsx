import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { isoDate, longDate, monthTitle, shortDay, weekdayIndex } from "../../convex/dates";
import { Button, ConfirmDialog, Field, Modal, Select, TextInput } from "../components/ui";
import { errorMessage } from "../lib/errors";
import { formatHours, hoursToInput, parseHours } from "../lib/format";

const WEEKDAYS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"] as const;
const COLORS = ["bg-peach", "bg-periwinkle", "bg-holiday", "bg-holiday-ar"] as const;
const NONE = "none";

type Day = {
  day: number;
  date: string;
  weekend: boolean;
  holiday: string | null;
  userId: Id<"users"> | null;
  name: string | null;
  called: boolean;
  hours: number;
  note: string | null;
};

type WeekChange = { monday: string; sunday: string; userId: Id<"users"> | null };

export function Guardias({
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
  const board = useQuery(api.guards.month, { year, month });
  const assign = useMutation(api.guards.assign);
  const assignWeek = useMutation(api.guards.assignWeek);
  const setCall = useMutation(api.guards.setCall);
  const [editing, setEditing] = useState<Day | null>(null);
  const [weekChange, setWeekChange] = useState<WeekChange | null>(null);
  const [pending, setPending] = useState(false);
  const today = localToday();

  if (board === undefined) return <p className="text-sm text-ink-soft">Cargando las guardias…</p>;
  if (board === null) return null;

  const people = board.people;
  const lead = (weekdayIndex(year, month, 1) + 6) % 7;
  const todayShift = board.days.find((day) => day.date === today);
  const personOptions = [
    { value: NONE, label: "Sin guardia" },
    ...people.map((person) => ({ value: person._id as string, label: person.name })),
  ];

  function colorOf(userId: string) {
    const index = people.findIndex((person) => person._id === userId);
    return index < 0 ? "bg-weekend" : (COLORS[index % COLORS.length] ?? "bg-peach");
  }

  function nameOf(userId: string | null) {
    return people.find((person) => person._id === userId)?.name ?? "nadie";
  }

  async function saveWeek(change: WeekChange) {
    setPending(true);
    try {
      await assignWeek({ monday: change.monday, userId: change.userId });
      setWeekChange(null);
      onToast(
        change.userId
          ? `La semana del ${shortDay(change.monday)} al ${shortDay(change.sunday)} queda para ${nameOf(change.userId)}.`
          : `La semana del ${shortDay(change.monday)} al ${shortDay(change.sunday)} queda sin guardia.`,
      );
    } catch (caught) {
      onError(errorMessage(caught));
    } finally {
      setPending(false);
    }
  }

  async function saveDay(day: Day, value: { userId: Id<"users"> | null; called: boolean; hours: number; note: string }) {
    if (value.userId !== day.userId) await assign({ date: day.date, userId: value.userId });
    if (value.userId) {
      await setCall({ date: day.date, called: value.called, hours: value.hours, note: value.note });
    }
  }

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-4xl leading-none">Guardias</h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-ink-soft">
            {monthTitle(year, month)}. Quién queda de guardia fuera del horario laboral, fines de semana y
            feriados. Las horas cuentan como extras solo si lo llamaron.
            {readOnly
              ? " Estás mirando las guardias, sin modificarlas."
              : " Tocá un día para asignarlo o marcar una llamada, o asigná la semana completa más abajo."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-sm font-semibold">
          {people.map((person) => (
            <span key={person._id} className={`rounded-full px-3 py-1.5 ${colorOf(person._id)}`}>
              {person.name}
            </span>
          ))}
        </div>
      </div>

      {todayShift && (
        <p className="rounded-2xl bg-card px-4 py-3 text-sm">
          {todayShift.name ? (
            <>
              Hoy está de guardia <strong>{todayShift.name}</strong>
            </>
          ) : (
            "Hoy no hay nadie de guardia"
          )}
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
            const className = `flex min-h-24 min-w-0 flex-col rounded-2xl px-2 py-2 text-left ${
              day.userId ? colorOf(day.userId) : "border border-dashed border-line"
            } ${day.date === today ? "ring-2 ring-copper" : ""}`;
            const body = (
              <>
                <span className="text-xs font-semibold tabular-nums">
                  {day.day}
                  {(day.holiday || day.weekend) && (
                    <span className="ml-1 font-normal text-ink-soft">{day.holiday ? "Feriado" : "Finde"}</span>
                  )}
                </span>
                <span className={`mt-1 truncate text-sm font-semibold ${day.name ? "" : "text-ink-soft"}`}>
                  {day.name ?? "Sin guardia"}
                </span>
                {day.called && (
                  <span className="mt-1 self-start rounded-full bg-inverse px-2 py-0.5 text-[10px] leading-4 font-semibold text-on-inverse">
                    Llamaron · {formatHours(day.hours)} h
                  </span>
                )}
                {day.holiday && <span className="mt-auto truncate text-[10px] leading-4 text-ink-soft">{day.holiday}</span>}
              </>
            );
            const title = [day.name ?? "Sin guardia", day.holiday, day.note].filter(Boolean).join(" · ");
            if (readOnly) {
              return (
                <div key={day.date} className={className} title={title}>
                  {body}
                </div>
              );
            }
            return (
              <button key={day.date} type="button" className={className} title={title} onClick={() => setEditing(day)}>
                {body}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div>
          <h3 className="font-display text-2xl">Por semana</h3>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {board.weeks.map((week) => (
              <article key={week.monday} className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-card px-4 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold">
                    {shortDay(week.monday)} – {shortDay(week.sunday)}
                  </p>
                  <p className="text-xs text-ink-soft">
                    {week.userId
                      ? `Guardia de ${nameOf(week.userId)}`
                      : week.assigned === 0
                        ? "Sin guardia"
                        : `Repartida · ${week.assigned} de 7 días asignados`}
                    {week.calls > 0 ? ` · ${week.calls} ${week.calls === 1 ? "llamada" : "llamadas"}` : ""}
                  </p>
                </div>
                {!readOnly && (
                  <Select
                    className="w-40 shrink-0"
                    label={`Guardia de la semana del ${shortDay(week.monday)}`}
                    value={week.userId ?? (week.assigned === 0 ? NONE : "")}
                    options={personOptions}
                    onChange={(value) => {
                      const change = {
                        monday: week.monday,
                        sunday: week.sunday,
                        userId: value === NONE ? null : (value as Id<"users">),
                      };
                      if (week.calls > 0) setWeekChange(change);
                      else void saveWeek(change);
                    }}
                  />
                )}
              </article>
            ))}
          </div>
        </div>

        <aside>
          <h3 className="font-display text-2xl">Resumen del mes</h3>
          <div className="mt-2 rounded-2xl border border-line bg-card px-4 py-3">
            {board.summary.length === 0 ? (
              <p className="text-sm text-ink-soft">Todavía no hay guardias asignadas este mes.</p>
            ) : (
              <ul className="divide-y divide-line">
                {board.summary.map((row) => (
                  <li key={row.userId} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <span>
                      <strong>{row.name}</strong>
                      <span className="block text-xs text-ink-soft">
                        {row.days} {row.days === 1 ? "día" : "días"} de guardia · {row.calls}{" "}
                        {row.calls === 1 ? "llamada" : "llamadas"}
                      </span>
                    </span>
                    <span className="font-semibold tabular-nums">{formatHours(row.hours, "0")} h</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      </div>

      {editing && (
        <DayDialog
          day={editing}
          options={personOptions}
          onClose={() => setEditing(null)}
          onError={onError}
          onSave={(value) => saveDay(editing, value)}
          onSaved={() => {
            setEditing(null);
            onToast(`Guardia del ${longDate(editing.date)} guardada.`);
          }}
        />
      )}
      {weekChange && (
        <ConfirmDialog
          title="Cambiar la semana"
          body={`Esa semana tiene llamadas cargadas. Los días que cambien de persona pierden la llamada y sus horas. ¿Pasar la semana a ${nameOf(weekChange.userId)}?`}
          confirmLabel="Cambiar"
          pending={pending}
          onClose={() => setWeekChange(null)}
          onConfirm={() => void saveWeek(weekChange)}
        />
      )}
    </section>
  );
}

function DayDialog({
  day,
  options,
  onClose,
  onSaved,
  onError,
  onSave,
}: {
  day: Day;
  options: { value: string; label: string }[];
  onClose: () => void;
  onSaved: () => void;
  onError: (message: string) => void;
  onSave: (value: { userId: Id<"users"> | null; called: boolean; hours: number; note: string }) => Promise<unknown>;
}) {
  const [person, setPerson] = useState<string>(day.userId ?? NONE);
  const [called, setCalled] = useState(day.called);
  const [hours, setHours] = useState(hoursToInput(day.hours));
  const [note, setNote] = useState(day.note ?? "");
  const [pending, setPending] = useState(false);
  const assigned = person !== NONE;

  return (
    <Modal
      title="Guardia"
      subtitle={`${longDate(day.date)}${day.holiday ? ` · ${day.holiday}` : day.weekend ? " · fin de semana" : ""}`}
      onClose={onClose}
    >
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          const parsed = parseHours(hours);
          if (assigned && called && !(parsed > 0 && parsed <= 24)) {
            onError("Poné cuántas horas trabajó, entre 0 y 24.");
            return;
          }
          setPending(true);
          void onSave({
            userId: assigned ? (person as Id<"users">) : null,
            called: assigned && called,
            hours: assigned && called ? parsed : 0,
            note,
          })
            .then(onSaved)
            .catch((caught) => {
              setPending(false);
              onError(errorMessage(caught));
            });
        }}
      >
        <Field label="De guardia">
          <Select
            value={person}
            options={options}
            onChange={(value) => {
              setPerson(value);
              if (value !== day.userId) {
                setCalled(false);
                setHours("");
                setNote("");
              }
            }}
          />
        </Field>
        {assigned && (
          <label className="flex items-center gap-2 text-sm font-semibold">
            <input
              type="checkbox"
              className="h-4 w-4 accent-copper"
              checked={called}
              onChange={(event) => setCalled(event.target.checked)}
            />
            Lo llamaron
          </label>
        )}
        {assigned && called && (
          <>
            <Field label="Horas trabajadas" hint="Son las horas extra que cuentan por esta guardia.">
              <TextInput
                required
                inputMode="decimal"
                value={hours}
                onChange={(event) => setHours(event.target.value)}
                placeholder="2,5"
              />
            </Field>
            <Field label="Motivo o ticket">
              <TextInput value={note} onChange={(event) => setNote(event.target.value)} placeholder="INC123456" />
            </Field>
          </>
        )}
        {assigned && !called && (
          <p className="text-xs leading-5 text-ink-soft">Si no lo llaman, la guardia no suma horas.</p>
        )}
        <Button type="submit" disabled={pending}>
          {pending ? "Guardando…" : "Guardar"}
        </Button>
      </form>
    </Modal>
  );
}

function localToday() {
  const now = new Date();
  return isoDate(now.getFullYear(), now.getMonth() + 1, now.getDate());
}
