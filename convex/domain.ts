import { ConvexError } from "convex/values";
import { isIsoDate } from "./dates";

export const TIPO_ORDER = [
  "bandeja",
  "gestion",
  "documentacion",
  "cierre",
  "problema",
  "requerimiento",
  "despliegue",
] as const;

export type Tipo = (typeof TIPO_ORDER)[number];
export type Country = "AR" | "CO";

export const TIPO_META: Record<
  Tipo,
  { label: string; asignacion: string; description: string; dot: string }
> = {
  bandeja: {
    label: "Incidente/Service Request",
    asignacion: "Incidente/Service Request",
    description: "Incidentes y service request",
    dot: "#3d7ea6",
  },
  gestion: {
    label: "Reuniones",
    asignacion: "Reuniones",
    description: "Reuniones y seguimiento",
    dot: "#2f6f5e",
  },
  documentacion: {
    label: "Documentación",
    asignacion: "Documentación",
    description: "Manuales, actas y documentos",
    dot: "#5c4d8a",
  },
  cierre: {
    label: "Cierre financiero",
    asignacion: "Cierre financiero",
    description: "Cierre del mes",
    dot: "#c4622d",
  },
  problema: {
    label: "Problema",
    asignacion: "Problemas",
    description: "PR",
    dot: "#a23b68",
  },
  requerimiento: {
    label: "Requerimiento",
    asignacion: "Requerimientos",
    description: "PPM",
    dot: "#a67914",
  },
  despliegue: {
    label: "Despliegue",
    asignacion: "Despliegue",
    description: "Un día, a QAM o producción",
    dot: "#9f3d3d",
  },
};

export const RELATED_KINDS = ["requerimiento", "problema", "incidente", "service"] as const;
export type RelatedKind = (typeof RELATED_KINDS)[number];
export const OUTCOMES = ["exitoso", "no_exitoso"] as const;
export type Outcome = (typeof OUTCOMES)[number];
export const URGENCIES = ["urgente", "normal"] as const;
export type Urgency = (typeof URGENCIES)[number];
export const DEPLOY_ENVIRONMENTS = ["QAM", "Producción"] as const;

export const RELATED_LABEL: Record<RelatedKind, string> = {
  requerimiento: "Requerimiento",
  problema: "Problema",
  incidente: "Incidente",
  service: "Service request",
};

export const OUTCOME_LABEL: Record<Outcome | "rollback", string> = {
  exitoso: "Exitoso",
  no_exitoso: "No exitoso (rollback)",
  rollback: "No exitoso (rollback)",
};

export const URGENCY_LABEL: Record<Urgency, string> = {
  urgente: "Urgente",
  normal: "Normal",
};

export function normalizeOutcome(value: string | null | undefined): Outcome | null {
  if (value === "exitoso") return "exitoso";
  if (value === "no_exitoso" || value === "rollback") return "no_exitoso";
  return null;
}

export function isRelatedKind(value: string): value is RelatedKind {
  return (RELATED_KINDS as readonly string[]).includes(value);
}

export function isOutcome(value: string): value is Outcome {
  return (OUTCOMES as readonly string[]).includes(value);
}

export function isUrgency(value: string): value is Urgency {
  return (URGENCIES as readonly string[]).includes(value);
}

export function normalizeUrgency(value: string | null | undefined): Urgency | null {
  if (value === "urgente" || value === "normal") return value;
  return null;
}

export function canClose(tipo: Tipo) {
  return tipo === "problema" || tipo === "requerimiento" || tipo === "bandeja" || tipo === "documentacion";
}

export function allocationTipo(item: { tipo: Tipo; relatedKind?: RelatedKind | null }): Tipo {
  if (item.tipo !== "despliegue") return item.tipo;
  if (item.relatedKind === "requerimiento") return "requerimiento";
  if (item.relatedKind === "problema") return "problema";
  if (item.relatedKind === "service" || item.relatedKind === "incidente") return "bandeja";
  return "despliegue";
}

function ticketKey(ticket: string | null | undefined) {
  const clean = ticket?.trim().toUpperCase();
  return clean || null;
}

const INCIDENT_MOTHER_NAMES = new Set([
  "incidente/service request",
  "incidentes & service request",
  "incidentes y service request",
]);

export function isIncidentMother(item: { tipo: string; name: string; ticket?: string | null }) {
  if (item.tipo !== "bandeja" || ticketKey(item.ticket)) return false;
  return INCIDENT_MOTHER_NAMES.has(item.name.trim().toLocaleLowerCase("es"));
}

function hangsFromIncidentMother(row: { relatedKind?: RelatedKind | null }, ticket: string) {
  if (row.relatedKind === "incidente" || row.relatedKind === "service") return true;
  return /^(INC|SR|SD)-/.test(ticket);
}

export function nestWithParent<
  T extends {
    tipo: Tipo;
    name: string;
    ticket?: string | null;
    relatedKind?: RelatedKind | null;
    relatedTicket?: string | null;
  },
>(rows: T[]) {
  const used = new Set<T>();
  const childrenOf = new Map<T, T[]>();
  const order = new Map(rows.map((row, index) => [row, index]));
  const mother = rows.find((row) => isIncidentMother(row));

  function adopt(parent: T, child: T) {
    const list = childrenOf.get(parent) ?? [];
    list.push(child);
    childrenOf.set(parent, list);
    used.add(child);
  }

  if (mother) {
    for (const row of rows) {
      if (row === mother || row.tipo !== "bandeja" || !ticketKey(row.ticket)) continue;
      adopt(mother, row);
    }
  }

  for (const row of rows) {
    if (row.tipo !== "despliegue") continue;
    const ticket = ticketKey(row.relatedTicket);
    if (!ticket) continue;
    const parent = rows.find(
      (other) => other !== row && other.tipo !== "despliegue" && ticketKey(other.ticket) === ticket,
    );
    if (parent) {
      adopt(parent, row);
      continue;
    }
    if (mother && hangsFromIncidentMother(row, ticket)) adopt(mother, row);
  }

  const nested: { row: T; nested: boolean; depth: number }[] = [];
  function place(row: T, depth: number) {
    nested.push({ row, nested: depth > 0, depth });
    const children = (childrenOf.get(row) ?? []).slice().sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
    for (const child of children) place(child, depth + 1);
  }
  for (const row of rows) {
    if (used.has(row)) continue;
    place(row, 0);
  }
  return nested;
}

export function rowsToShow<
  T extends {
    tipo: Tipo;
    name: string;
    ticket?: string | null;
    relatedKind?: RelatedKind | null;
    relatedTicket?: string | null;
    total: number;
  },
>(rows: T[]) {
  const nested = nestWithParent(rows);
  const keep = nested.map(() => false);
  for (let index = 0; index < nested.length; index += 1) {
    const current = nested[index];
    if (!current || current.row.total <= 0) continue;
    keep[index] = true;
    let depth = current.depth;
    for (let previous = index - 1; previous >= 0 && depth > 0; previous -= 1) {
      const ancestor = nested[previous];
      if (!ancestor || ancestor.depth >= depth) continue;
      keep[previous] = true;
      depth = ancestor.depth;
    }
  }
  return nested.filter((_, index) => keep[index]);
}

export function saneEndedOn(endedOn: string | null | undefined) {
  if (!endedOn || !isIsoDate(endedOn)) return null;
  const year = Number(endedOn.slice(0, 4));
  if (year < 2020 || year > 2100) return null;
  return endedOn;
}

export function closedBeforeMonth(endedOn: string | null | undefined, year: number, month: number) {
  const end = saneEndedOn(endedOn);
  if (!end) return false;
  const [endYear, endMonth] = end.split("-").map(Number);
  if (!endYear || !endMonth) return false;
  return year > endYear || (year === endYear && month > endMonth);
}

export function isTipo(value: string): value is Tipo {
  return (TIPO_ORDER as readonly string[]).includes(value);
}

export function roundHours(value: number) {
  return Math.round(value * 4) / 4;
}

function numberedTicket(ticket: string, prefix: string, example: string, message: string) {
  const match = ticket.match(new RegExp(`^(?:${prefix}-?)?(\\d{2,})$`));
  if (!match) throw new ConvexError(message.replace("{ejemplo}", example));
  return `${prefix}-${match[1]}`;
}

export function normalizeItem(input: {
  tipo: string;
  name: string;
  ticket?: string | null;
  deployDate?: string | null;
  environment?: string | null;
  notes?: string | null;
  endedOn?: string | null;
  relatedKind?: string | null;
  relatedTicket?: string | null;
  outcome?: string | null;
  urgency?: string | null;
}) {
  if (!isTipo(input.tipo)) throw new ConvexError("Elegí un tipo de ítem.");
  const tipo = input.tipo;
  let ticket = (input.ticket ?? "").trim().toUpperCase().replace(/\s+/g, "");
  let relatedKind: RelatedKind | null = null;
  let relatedTicket: string | null = null;
  let outcome: Outcome | null = null;
  let urgency: Urgency | null = null;
  let deployDate: string | null = null;
  let environment: string | null = null;
  let endedOn: string | null = null;

  if (tipo === "problema") {
    ticket = numberedTicket(
      ticket,
      "PR",
      "PR-961",
      "El problema necesita el número de PR. Por ejemplo, {ejemplo}.",
    );
  } else if (tipo === "requerimiento") {
    ticket = numberedTicket(
      ticket,
      "PPM",
      "PPM-5528",
      "El requerimiento necesita el número de PPM. Por ejemplo, {ejemplo}.",
    );
  } else if (tipo === "despliegue") {
    const change = ticket.match(/^(?:CH-?)?(\d{3,8})$/);
    if (!change) {
      throw new ConvexError("El despliegue necesita el número de cambio. Por ejemplo, CH-0000.");
    }
    ticket = `CH-${change[1]}`;
    const rawDate = (input.deployDate ?? "").trim();
    if (!isIsoDate(rawDate)) {
      throw new ConvexError("El despliegue dura un solo día. Elegí la fecha del cambio.");
    }
    deployDate = rawDate;
    const environmentName = (input.environment ?? "").trim();
    if (environmentName !== "QAM" && environmentName !== "Producción") {
      throw new ConvexError("Elegí el ambiente: QAM o Producción.");
    }
    environment = environmentName;
    const kind = (input.relatedKind ?? "").trim();
    if (!isRelatedKind(kind)) {
      throw new ConvexError(
        "Indicá si el cambio sale de un requerimiento, un problema, un incidente o un service request.",
      );
    }
    relatedKind = kind;
    const linked = (input.relatedTicket ?? "").trim().toUpperCase().replace(/\s+/g, "");
    if (kind === "requerimiento") {
      relatedTicket = numberedTicket(linked, "PPM", "PPM-5528", "El requerimiento relacionado necesita un PPM. Por ejemplo, {ejemplo}.");
    } else if (kind === "problema") {
      relatedTicket = numberedTicket(linked, "PR", "PR-961", "El problema relacionado necesita un PR. Por ejemplo, {ejemplo}.");
    } else if (kind === "incidente") {
      relatedTicket = numberedTicket(linked, "INC", "INC-1024", "El incidente relacionado necesita un número. Por ejemplo, {ejemplo}.");
    } else {
      const sdMatch = linked.match(/^(?:(SR|SD)-?)?(\d{2,})$/);
      if (!sdMatch) {
        throw new ConvexError("El service request relacionado necesita un número. Por ejemplo, SR-204 o SD-204.");
      }
      relatedTicket = `${sdMatch[1] ?? "SR"}-${sdMatch[2]}`;
    }
    const result = (input.outcome ?? "").trim();
    if (!result) {
      outcome = null;
    } else if (result === "exitoso") {
      outcome = "exitoso";
    } else if (result === "no_exitoso" || result === "rollback") {
      outcome = "no_exitoso";
    } else {
      throw new ConvexError("Indicá si el despliegue fue exitoso o no exitoso (rollback).");
    }
    const pace = (input.urgency ?? "").trim();
    if (!isUrgency(pace)) {
      throw new ConvexError("Indicá si el cambio es urgente o normal.");
    }
    urgency = pace;
  } else if (tipo === "gestion" || tipo === "cierre" || tipo === "documentacion") {
    ticket = "";
  } else if (tipo === "bandeja") {
    const incident = ticket.match(/^INC-?(\d{2,})$/);
    const service = ticket.match(/^(SR|SD)-?(\d{2,})$/);
    if (incident) ticket = `INC-${incident[1]}`;
    else if (service) ticket = `${service[1]}-${service[2]}`;
    else if (ticket && !/^[A-Z0-9-]{2,40}$/.test(ticket)) {
      throw new ConvexError("El ticket solo puede tener letras, números y guiones.");
    }
  } else if (ticket && !/^[A-Z0-9-]{2,40}$/.test(ticket)) {
    throw new ConvexError("El ticket solo puede tener letras, números y guiones.");
  }

  if (canClose(tipo)) {
    const rawEnd = (input.endedOn ?? "").trim();
    if (rawEnd) {
      const end = saneEndedOn(rawEnd);
      if (!end) throw new ConvexError("La fecha de terminado no es válida.");
      endedOn = end;
    }
  }

  let name = input.name.trim().replace(/\s+/g, " ");
  if (!name) {
    if (tipo === "bandeja" && ticket.startsWith("INC-")) name = `Incidente ${ticket}`;
    else if (tipo === "bandeja" && (ticket.startsWith("SR-") || ticket.startsWith("SD-"))) name = `Service request ${ticket}`;
    else if (tipo === "bandeja" && ticket) name = ticket;
    else if (tipo === "bandeja") name = "Incidente/Service Request";
    else if (tipo === "gestion") name = "Reuniones";
    else if (tipo === "documentacion") name = "Documentación";
    else if (tipo === "cierre") name = "Cierre financiero";
    else name = ticket || "Despliegue";
  }
  if (name.length > 140) throw new ConvexError("El nombre es demasiado largo.");

  const notes = (input.notes ?? "").trim();
  return {
    tipo,
    name,
    ticket: ticket || null,
    deployDate,
    environment,
    notes: notes ? notes.slice(0, 500) : null,
    endedOn,
    relatedKind,
    relatedTicket,
    outcome,
    urgency,
  };
}

export function sameItem(
  left: { tipo: Tipo; name: string; ticket: string | null },
  right: { tipo: Tipo; name: string; ticket: string | null },
) {
  if (left.tipo !== right.tipo) return false;
  const leftTicket = left.ticket?.trim() || null;
  const rightTicket = right.ticket?.trim() || null;
  if (leftTicket || rightTicket) return leftTicket === rightTicket;
  return left.name.toLocaleLowerCase("es") === right.name.toLocaleLowerCase("es");
}
