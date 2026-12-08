// API › Clinical care › patient-records · business logic (service) · used by: Receptionist, Doctor and Patient
// What it does: Intake, consent and questionnaire forms: templates, sending (by hand or when a visit is booked), completion by the patient in the portal or by staff at the desk, and signatures.
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma, UserRole } from "@prisma/client";
import { AuthenticatedUser } from "../../access/auth/auth.types";
import { Permission } from "../../access/auth/permissions";
import { recordAudit } from "../../platform/common/audit";
import { NotificationService } from "../../platform/notifications/notification.service";
import { PrismaService } from "../../platform/prisma/prisma.service";

export const FIELD_TYPES = ["heading", "text", "textarea", "yesno", "choice", "multichoice", "date", "number", "consent", "signature"] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

/** Patient record fields an intake answer can update. */
export const CHART_FIELDS = {
  allergies: "Allergies",
  medications: "Current medications",
  medicalHistory: "Medical history",
  phone: "Phone",
  email: "Email",
  emergencyContactName: "Emergency contact name",
  emergencyContactRelationship: "Emergency contact relationship",
  emergencyContactPhone: "Emergency contact phone",
} as const;
export type ChartField = keyof typeof CHART_FIELDS;

export type FormField = {
  id: string;
  type: FieldType;
  label: string;
  required?: boolean;
  options?: string[];
  /** Points for each option, in order (scored questionnaires). */
  scores?: number[];
  help?: string;
  mapsTo?: ChartField;
};

export type Scoring = { bands: Array<{ min: number; max: number; label: string }> };

const FREQUENCY = ["Not at all", "Several days", "More than half the days", "Nearly every day"];
const scored = (id: string, label: string): FormField => ({ id, type: "choice", label, required: true, options: FREQUENCY, scores: [0, 1, 2, 3] });

/** Validated, public-domain screening questionnaires with their standard scoring bands. */
const SCORED_LIBRARY: Record<string, { name: string; description: string; fields: FormField[]; scoring: Scoring }> = {
  "phq-9": {
    name: "PHQ-9 (depression)",
    description: "Over the last 2 weeks, how often have you been bothered by any of the following problems?",
    fields: [
      scored("q1", "Little interest or pleasure in doing things"),
      scored("q2", "Feeling down, depressed, or hopeless"),
      scored("q3", "Trouble falling or staying asleep, or sleeping too much"),
      scored("q4", "Feeling tired or having little energy"),
      scored("q5", "Poor appetite or overeating"),
      scored("q6", "Feeling bad about yourself, or that you are a failure or have let yourself or your family down"),
      scored("q7", "Trouble concentrating on things, such as reading the newspaper or watching television"),
      scored("q8", "Moving or speaking so slowly that other people could have noticed, or the opposite: being so fidgety or restless that you have been moving around a lot more than usual"),
      scored("q9", "Thoughts that you would be better off dead, or of hurting yourself in some way"),
      { id: "difficulty", type: "choice", label: "If you checked off any problems, how difficult have these problems made it for you to do your work, take care of things at home, or get along with other people?", options: ["Not difficult at all", "Somewhat difficult", "Very difficult", "Extremely difficult"] },
    ],
    scoring: { bands: [
      { min: 0, max: 4, label: "Minimal" },
      { min: 5, max: 9, label: "Mild" },
      { min: 10, max: 14, label: "Moderate" },
      { min: 15, max: 19, label: "Moderately severe" },
      { min: 20, max: 27, label: "Severe" },
    ] },
  },
  "gad-7": {
    name: "GAD-7 (anxiety)",
    description: "Over the last 2 weeks, how often have you been bothered by the following problems?",
    fields: [
      scored("q1", "Feeling nervous, anxious, or on edge"),
      scored("q2", "Not being able to stop or control worrying"),
      scored("q3", "Worrying too much about different things"),
      scored("q4", "Trouble relaxing"),
      scored("q5", "Being so restless that it is hard to sit still"),
      scored("q6", "Becoming easily annoyed or irritable"),
      scored("q7", "Feeling afraid, as if something awful might happen"),
    ],
    scoring: { bands: [
      { min: 0, max: 4, label: "Minimal" },
      { min: 5, max: 9, label: "Mild" },
      { min: 10, max: 14, label: "Moderate" },
      { min: 15, max: 21, label: "Severe" },
    ] },
  },
};

/** Total of the points for each answered scored question, with its band. */
export function scoreAnswers(fields: FormField[], answers: Record<string, unknown>, scoring: Scoring | null) {
  const scoredFields = fields.filter((field) => field.scores?.length && field.options?.length);
  if (!scoring || !scoredFields.length) return null;
  let total = 0;
  for (const field of scoredFields) {
    const index = field.options!.indexOf(String(answers[field.id] ?? ""));
    if (index >= 0) total += field.scores![index] ?? 0;
  }
  const band = scoring.bands.find((row) => total >= row.min && total <= row.max);
  return { score: total, label: band?.label ?? null };
}

export const FORM_KINDS = ["INTAKE", "CONSENT", "QUESTIONNAIRE"] as const;

/** Ready-made templates a practice can start from and edit. */
const LIBRARY: Record<string, { name: string; description: string; kind: (typeof FORM_KINDS)[number]; fields: FormField[] }> = {
  "new-patient-intake": {
    name: "New patient intake",
    description: "Contact details, emergency contact, history, medications and allergies.",
    kind: "INTAKE",
    fields: [
      { id: "h-contact", type: "heading", label: "Your contact details" },
      { id: "phone", type: "text", label: "Mobile phone", required: true, mapsTo: "phone" },
      { id: "email", type: "text", label: "Email", mapsTo: "email" },
      { id: "h-emergency", type: "heading", label: "Emergency contact" },
      { id: "ec-name", type: "text", label: "Name", required: true, mapsTo: "emergencyContactName" },
      { id: "ec-rel", type: "text", label: "Relationship to you", mapsTo: "emergencyContactRelationship" },
      { id: "ec-phone", type: "text", label: "Phone", required: true, mapsTo: "emergencyContactPhone" },
      { id: "h-health", type: "heading", label: "Your health" },
      { id: "reason", type: "textarea", label: "What brings you in?", required: true },
      { id: "history", type: "textarea", label: "Past medical conditions and surgeries", mapsTo: "medicalHistory" },
      { id: "medications", type: "textarea", label: "Medications you take (with doses)", mapsTo: "medications" },
      { id: "allergies", type: "textarea", label: "Allergies (medications, foods, latex)", help: "Write \"None\" if you have none.", required: true, mapsTo: "allergies" },
      { id: "smoker", type: "choice", label: "Tobacco use", options: ["Never", "Former", "Current"] },
      { id: "pregnant", type: "yesno", label: "Are you pregnant or could you be?" },
      { id: "signature", type: "signature", label: "I confirm this information is accurate", required: true },
    ],
  },
  "consent-to-treat": {
    name: "Consent to treat & privacy acknowledgment",
    description: "Consent to treatment and acknowledgment of the notice of privacy practices.",
    kind: "CONSENT",
    fields: [
      { id: "treat", type: "consent", label: "I consent to examination and treatment by the practice's clinicians.", required: true },
      { id: "privacy", type: "consent", label: "I have received or been offered the Notice of Privacy Practices.", required: true },
      { id: "contact", type: "multichoice", label: "The practice may contact me by", options: ["Phone", "Text message", "Email", "Patient portal"] },
      { id: "signature", type: "signature", label: "Signature of patient or legal representative", required: true },
    ],
  },
  "financial-policy": {
    name: "Financial policy agreement",
    description: "Insurance assignment, patient responsibility and cancellation policy.",
    kind: "CONSENT",
    fields: [
      { id: "assign", type: "consent", label: "I authorize my insurance to pay the practice directly for services provided.", required: true },
      { id: "responsible", type: "consent", label: "I understand I'm responsible for copays, deductibles, coinsurance and services my plan doesn't cover.", required: true },
      { id: "cancel", type: "consent", label: "I understand the practice's cancellation and missed-appointment policy.", required: true },
      { id: "signature", type: "signature", label: "Signature", required: true },
    ],
  },
};

type Template = { id: string; name: string; description: string | null; kind: string; fields: FormField[]; scoring?: unknown };

function validateFields(fields: unknown): FormField[] {
  if (!Array.isArray(fields) || !fields.length) throw new BadRequestException("Add at least one field.");
  if (fields.length > 100) throw new BadRequestException("A form can have at most 100 fields.");
  const ids = new Set<string>();
  return fields.map((raw, index) => {
    const field = raw as Partial<FormField>;
    const label = typeof field.label === "string" ? field.label.trim() : "";
    if (!label || label.length > 500) throw new BadRequestException(`Field ${index + 1} needs a label (up to 500 characters).`);
    if (!field.type || !FIELD_TYPES.includes(field.type)) throw new BadRequestException(`Field "${label}" has an unknown type.`);
    const id = (typeof field.id === "string" && /^[a-z0-9-]{1,40}$/.test(field.id) ? field.id : `f${index + 1}`);
    if (ids.has(id)) throw new BadRequestException(`Two fields share the id "${id}".`);
    ids.add(id);
    const options = (field.type === "choice" || field.type === "multichoice")
      ? (Array.isArray(field.options) ? field.options.map((option) => String(option).trim()).filter(Boolean).slice(0, 30) : [])
      : undefined;
    if (options && options.length < 2) throw new BadRequestException(`"${label}" needs at least two options.`);
    if (field.mapsTo && !(field.mapsTo in CHART_FIELDS)) throw new BadRequestException(`"${label}" maps to an unknown chart field.`);
    const scores = options && Array.isArray(field.scores) && field.scores.length === options.length && field.scores.every((value) => Number.isInteger(value) && Math.abs(value) <= 100)
      ? field.scores
      : undefined;
    return {
      id,
      type: field.type,
      label,
      required: field.type === "heading" ? false : Boolean(field.required),
      ...(options ? { options } : {}),
      ...(scores ? { scores } : {}),
      ...(typeof field.help === "string" && field.help.trim() ? { help: field.help.trim().slice(0, 300) } : {}),
      ...(field.mapsTo && ["text", "textarea"].includes(field.type) ? { mapsTo: field.mapsTo } : {}),
    };
  });
}

/** Checks answers against the form and returns them cleaned. */
function validateAnswers(fields: FormField[], raw: unknown, signatureName: string | undefined) {
  const answers = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out: Record<string, string | string[] | boolean | number | null> = {};
  for (const field of fields) {
    if (field.type === "heading") continue;
    const value = answers[field.id];
    const missing = value === undefined || value === null || value === "" || (Array.isArray(value) && !value.length);
    if (field.type === "signature") {
      const name = signatureName?.trim();
      if (field.required && !name) throw new BadRequestException(`Sign "${field.label}" by typing your full name.`);
      out[field.id] = name || null;
      continue;
    }
    if (field.type === "consent") {
      if (field.required && value !== true) throw new BadRequestException(`Please agree to: ${field.label}`);
      out[field.id] = value === true;
      continue;
    }
    if (missing) {
      if (field.required) throw new BadRequestException(`"${field.label}" is required.`);
      out[field.id] = null;
      continue;
    }
    switch (field.type) {
      case "text":
      case "textarea":
        out[field.id] = String(value).slice(0, field.type === "text" ? 300 : 5000);
        break;
      case "yesno":
        if (value !== "yes" && value !== "no") throw new BadRequestException(`Answer yes or no to "${field.label}".`);
        out[field.id] = value;
        break;
      case "choice":
        if (!field.options?.includes(String(value))) throw new BadRequestException(`Choose an option for "${field.label}".`);
        out[field.id] = String(value);
        break;
      case "multichoice": {
        const picked = (Array.isArray(value) ? value : [value]).map(String).filter((option) => field.options?.includes(option));
        out[field.id] = picked;
        break;
      }
      case "date":
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value))) throw new BadRequestException(`"${field.label}" needs a date.`);
        out[field.id] = String(value);
        break;
      case "number": {
        const number = Number(value);
        if (!Number.isFinite(number)) throw new BadRequestException(`"${field.label}" needs a number.`);
        out[field.id] = number;
        break;
      }
    }
  }
  return out;
}

const SUBMISSION_SELECT = {
  id: true, status: true, sentAt: true, dueAt: true, completedAt: true, signatureName: true, signedAt: true, appointmentId: true, score: true, scoreLabel: true,
  templateSnapshot: true, answers: true,
  template: { select: { id: true, name: true, kind: true } },
  patient: { select: { id: true, firstName: true, lastName: true } },
} satisfies Prisma.FormSubmissionSelect;

/**
 * Intake, consent and questionnaire forms: templates, sending (by hand or when a visit
 * is booked), completion by the patient in the portal or by staff at the desk, and
 * signatures. Completed answers to chart-mapped questions update the patient record.
 */
@Injectable()
export class FormsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
  ) {}

  /* ---------- Templates ---------- */

  library() {
    return [
      ...Object.entries(LIBRARY).map(([key, template]) => ({ key, name: template.name, description: template.description, kind: template.kind, fieldCount: template.fields.length })),
      ...Object.entries(SCORED_LIBRARY).map(([key, template]) => ({ key, name: template.name, description: "Scored screening questionnaire with standard severity bands.", kind: "QUESTIONNAIRE" as const, fieldCount: template.fields.length })),
    ];
  }

  meta() {
    return { fieldTypes: FIELD_TYPES, chartFields: Object.entries(CHART_FIELDS).map(([key, label]) => ({ key, label })), kinds: FORM_KINDS, library: this.library() };
  }

  async listTemplates(user: AuthenticatedUser) {
    const templates = await this.prisma.formTemplate.findMany({
      where: { organizationId: user.organizationId },
      orderBy: [{ active: "desc" }, { name: "asc" }],
      include: { _count: { select: { submissions: true } } },
    });
    return templates.map(({ _count, ...template }) => ({ ...template, submissions: _count.submissions }));
  }

  async createTemplate(
    input: { name: string; description?: string; kind: string; fields?: unknown; autoSend?: boolean; visitTypes?: string[]; fromLibrary?: string },
    user: AuthenticatedUser,
    ipAddress?: string,
  ) {
    const scoredBase = input.fromLibrary ? SCORED_LIBRARY[input.fromLibrary] : null;
    const base = input.fromLibrary ? LIBRARY[input.fromLibrary] ?? (scoredBase ? { ...scoredBase, kind: "QUESTIONNAIRE" as const } : null) : null;
    if (input.fromLibrary && !base) throw new BadRequestException("Unknown starter form.");
    const fields = validateFields(input.fields ?? base?.fields);
    const kind = (input.kind || base?.kind || "INTAKE").toUpperCase();
    if (!FORM_KINDS.includes(kind as (typeof FORM_KINDS)[number])) throw new BadRequestException("Choose intake, consent or questionnaire.");
    return this.prisma.$transaction(async (tx) => {
      const template = await tx.formTemplate.create({
        data: {
          organizationId: user.organizationId,
          name: (input.name?.trim() || base?.name || "Untitled form").slice(0, 120),
          description: (input.description?.trim() || base?.description || "").slice(0, 500) || null,
          kind,
          fields: fields as unknown as Prisma.InputJsonValue,
          autoSend: Boolean(input.autoSend),
          visitTypes: input.visitTypes ?? [],
          scoring: scoredBase ? (scoredBase.scoring as unknown as Prisma.InputJsonValue) : undefined,
          createdById: user.id,
        },
      });
      await recordAudit(tx, user, "FORM_TEMPLATE_CREATED", "FormTemplate", template.id, { ipAddress });
      return template;
    });
  }

  async updateTemplate(
    id: string,
    input: { name?: string; description?: string | null; kind?: string; fields?: unknown; active?: boolean; autoSend?: boolean; visitTypes?: string[] },
    user: AuthenticatedUser,
    ipAddress?: string,
  ) {
    const existing = await this.prisma.formTemplate.findFirst({ where: { id, organizationId: user.organizationId } });
    if (!existing) throw new NotFoundException("Form not found.");
    const fields = input.fields !== undefined ? validateFields(input.fields) : undefined;
    const kind = input.kind?.toUpperCase();
    if (kind && !FORM_KINDS.includes(kind as (typeof FORM_KINDS)[number])) throw new BadRequestException("Choose intake, consent or questionnaire.");
    return this.prisma.$transaction(async (tx) => {
      const template = await tx.formTemplate.update({
        where: { id },
        data: {
          name: input.name?.trim().slice(0, 120) || undefined,
          description: input.description === undefined ? undefined : input.description?.trim().slice(0, 500) || null,
          kind,
          fields: fields as unknown as Prisma.InputJsonValue | undefined,
          active: input.active,
          autoSend: input.autoSend,
          visitTypes: input.visitTypes,
        },
      });
      await recordAudit(tx, user, "FORM_TEMPLATE_UPDATED", "FormTemplate", id, { ipAddress });
      return template;
    });
  }

  /* ---------- Sending ---------- */

  async send(input: { templateId: string; patientId: string; appointmentId?: string; dueAt?: string }, user: AuthenticatedUser, ipAddress?: string) {
    const [template, patient] = await Promise.all([
      this.prisma.formTemplate.findFirst({ where: { id: input.templateId, organizationId: user.organizationId, active: true } }),
      this.prisma.patient.findFirst({ where: { id: input.patientId, organizationId: user.organizationId }, select: { id: true, userId: true } }),
    ]);
    if (!template) throw new NotFoundException("Form not found or inactive.");
    if (!patient) throw new NotFoundException("Patient not found.");
    const pending = await this.prisma.formSubmission.findFirst({ where: { organizationId: user.organizationId, patientId: patient.id, templateId: template.id, status: "SENT" }, select: { id: true } });
    if (pending) throw new BadRequestException("This form is already waiting for the patient.");
    const submission = await this.createSubmission(template as unknown as Template, patient, user.organizationId, user.id, input.appointmentId ?? null, input.dueAt ? new Date(`${input.dueAt}T23:59:00Z`) : null);
    await recordAudit(this.prisma, user, "FORM_SENT", "FormSubmission", submission.id, { details: { templateId: template.id, patientId: patient.id }, ipAddress });
    return submission;
  }

  /**
   * Called when a visit is booked: sends each active auto-send form that matches the
   * visit type, unless the patient already has it waiting or completed it this year.
   */
  async autoSendForAppointment(appointment: { id: string; organizationId: string; patientId: string; visitType: string; startsAt: Date }, actorId: string) {
    const templates = await this.prisma.formTemplate.findMany({
      where: { organizationId: appointment.organizationId, active: true, autoSend: true },
    });
    const matching = templates.filter((template) => !template.visitTypes.length || template.visitTypes.includes(appointment.visitType));
    if (!matching.length) return 0;
    const patient = await this.prisma.patient.findFirst({ where: { id: appointment.patientId, organizationId: appointment.organizationId }, select: { id: true, userId: true } });
    if (!patient) return 0;
    const yearAgo = new Date(Date.now() - 365 * 86_400_000);
    let sent = 0;
    for (const template of matching) {
      const existing = await this.prisma.formSubmission.findFirst({
        where: {
          organizationId: appointment.organizationId, patientId: patient.id, templateId: template.id,
          OR: [{ status: "SENT" }, { status: "COMPLETED", completedAt: { gte: yearAgo } }],
        },
        select: { id: true },
      });
      if (existing) continue;
      await this.createSubmission(template as unknown as Template, patient, appointment.organizationId, actorId, appointment.id, appointment.startsAt, false);
      sent += 1;
    }
    if (sent && patient.userId) {
      await this.notifications.notifyUser(appointment.organizationId, patient.userId, {
        type: "FORMS_REQUESTED",
        title: `Please complete ${sent} form${sent === 1 ? "" : "s"} before your visit`,
        body: "It takes a few minutes and saves time at check-in.",
        link: "/dashboard/patient/forms",
      });
    }
    return sent;
  }

  private async createSubmission(template: Template, patient: { id: string; userId: string | null }, organizationId: string, actorId: string, appointmentId: string | null, dueAt: Date | null, notify = true) {
    const submission = await this.prisma.formSubmission.create({
      data: {
        organizationId,
        templateId: template.id,
        patientId: patient.id,
        appointmentId,
        dueAt,
        templateSnapshot: { name: template.name, description: template.description, kind: template.kind, fields: template.fields, scoring: template.scoring ?? null } as unknown as Prisma.InputJsonValue,
        createdById: actorId,
      },
      select: SUBMISSION_SELECT,
    });
    if (notify && patient.userId) {
      await this.notifications.notifyUser(organizationId, patient.userId, {
        type: "FORMS_REQUESTED",
        title: `The practice sent you a form: ${template.name}`,
        link: `/dashboard/patient/forms/${submission.id}`,
      });
    }
    return submission;
  }

  async cancel(id: string, user: AuthenticatedUser, ipAddress?: string) {
    const submission = await this.prisma.formSubmission.findFirst({ where: { id, organizationId: user.organizationId }, select: { id: true, status: true } });
    if (!submission) throw new NotFoundException("Form not found.");
    if (submission.status !== "SENT") throw new BadRequestException("Only forms waiting for the patient can be cancelled.");
    await this.prisma.formSubmission.update({ where: { id }, data: { status: "CANCELLED" } });
    await recordAudit(this.prisma, user, "FORM_CANCELLED", "FormSubmission", id, { ipAddress });
    return { cancelled: true };
  }

  /* ---------- Reading ---------- */

  async forPatient(patientId: string, user: AuthenticatedUser) {
    const rows = await this.prisma.formSubmission.findMany({
      where: { organizationId: user.organizationId, patientId },
      select: SUBMISSION_SELECT,
      orderBy: { sentAt: "desc" },
    });
    return rows.map((row) => this.redact(row, user));
  }

  async getSubmission(id: string, user: AuthenticatedUser) {
    const submission = await this.prisma.formSubmission.findFirst({ where: { id, organizationId: user.organizationId }, select: SUBMISSION_SELECT });
    if (!submission) throw new NotFoundException("Form not found.");
    return this.redact(submission, user);
  }

  /** Questionnaire answers and scores are clinical: hidden from staff without clinical access. */
  private redact<T extends { template: { kind: string }; answers: Prisma.JsonValue | null; score: number | null; scoreLabel: string | null }>(row: T, user: AuthenticatedUser): T {
    if (row.template.kind !== "QUESTIONNAIRE" || user.permissions.includes(Permission.ClinicalRead)) return row;
    return { ...row, answers: null, score: null, scoreLabel: null };
  }

  /** Scored questionnaire results over time, for charting progress (clinicians only). */
  async scores(patientId: string, user: AuthenticatedUser) {
    if (!user.permissions.includes(Permission.ClinicalRead)) throw new ForbiddenException("Questionnaire scores are part of the clinical record.");
    const rows = await this.prisma.formSubmission.findMany({
      where: { organizationId: user.organizationId, patientId, status: "COMPLETED", score: { not: null } },
      select: { id: true, completedAt: true, score: true, scoreLabel: true, template: { select: { id: true, name: true } } },
      orderBy: { completedAt: "asc" },
    });
    const byForm = new Map<string, { templateId: string; name: string; results: Array<{ id: string; date: Date | null; score: number; label: string | null }> }>();
    for (const row of rows) {
      const entry = byForm.get(row.template.id) ?? { templateId: row.template.id, name: row.template.name, results: [] };
      entry.results.push({ id: row.id, date: row.completedAt, score: row.score!, label: row.scoreLabel });
      byForm.set(row.template.id, entry);
    }
    return [...byForm.values()];
  }

  /** Forms still waiting, soonest due first: the patient forms report. */
  async outstanding(user: AuthenticatedUser) {
    const rows = await this.prisma.formSubmission.findMany({
      where: { organizationId: user.organizationId, status: "SENT" },
      select: { id: true, sentAt: true, dueAt: true, template: { select: { name: true } }, patient: { select: { id: true, firstName: true, lastName: true, userId: true } } },
      orderBy: [{ dueAt: "asc" }, { sentAt: "asc" }],
    });
    const now = new Date();
    return rows.map((row) => ({
      id: row.id,
      formName: row.template.name,
      patient: { id: row.patient.id, firstName: row.patient.firstName, lastName: row.patient.lastName, hasPortal: Boolean(row.patient.userId) },
      sentAt: row.sentAt,
      dueAt: row.dueAt,
      overdue: Boolean(row.dueAt && row.dueAt < now),
    }));
  }

  /* ---------- Completing ---------- */

  /** Staff complete a form with the patient at the front desk. */
  async completeByStaff(id: string, input: { answers: unknown; signatureName?: string }, user: AuthenticatedUser, ipAddress?: string) {
    const submission = await this.prisma.formSubmission.findFirst({ where: { id, organizationId: user.organizationId } });
    if (!submission) throw new NotFoundException("Form not found.");
    return this.complete(submission, input, user, ipAddress);
  }

  async myForms(user: AuthenticatedUser) {
    const patient = await this.ownPatient(user);
    return this.prisma.formSubmission.findMany({
      where: { organizationId: user.organizationId, patientId: patient.id, status: { in: ["SENT", "COMPLETED"] } },
      select: SUBMISSION_SELECT,
      orderBy: [{ status: "desc" }, { sentAt: "desc" }],
    });
  }

  async myForm(id: string, user: AuthenticatedUser) {
    const patient = await this.ownPatient(user);
    const submission = await this.prisma.formSubmission.findFirst({ where: { id, organizationId: user.organizationId, patientId: patient.id, status: { not: "CANCELLED" } }, select: SUBMISSION_SELECT });
    if (!submission) throw new NotFoundException("Form not found.");
    return submission;
  }

  async mySubmit(id: string, input: { answers: unknown; signatureName?: string }, user: AuthenticatedUser, ipAddress?: string) {
    const patient = await this.ownPatient(user);
    const submission = await this.prisma.formSubmission.findFirst({ where: { id, organizationId: user.organizationId, patientId: patient.id } });
    if (!submission) throw new NotFoundException("Form not found.");
    return this.complete(submission, input, user, ipAddress);
  }

  private async complete(
    submission: { id: string; status: string; patientId: string; templateSnapshot: Prisma.JsonValue },
    input: { answers: unknown; signatureName?: string },
    user: AuthenticatedUser,
    ipAddress?: string,
  ) {
    if (submission.status !== "SENT") throw new BadRequestException(submission.status === "COMPLETED" ? "This form was already completed." : "This form was cancelled.");
    const snapshot = submission.templateSnapshot as { fields: FormField[]; scoring?: Scoring | null };
    const answers = validateAnswers(snapshot.fields, input.answers, input.signatureName);
    const result = scoreAnswers(snapshot.fields, answers, snapshot.scoring ?? null);
    const signed = snapshot.fields.some((field) => field.type === "signature") && input.signatureName?.trim();

    // Chart-mapped answers update the patient record.
    const chart: Record<string, string> = {};
    for (const field of snapshot.fields) {
      const value = answers[field.id];
      if (field.mapsTo && typeof value === "string" && value.trim()) chart[field.mapsTo] = value.trim();
    }
    if (chart.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(chart.email)) delete chart.email;

    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.formSubmission.updateMany({
        where: { id: submission.id, status: "SENT" },
        data: {
          status: "COMPLETED",
          answers: answers as Prisma.InputJsonValue,
          completedAt: new Date(),
          completedById: user.id,
          ...(result ? { score: result.score, scoreLabel: result.label } : {}),
          ...(signed ? { signatureName: input.signatureName!.trim().slice(0, 120), signedAt: new Date(), signatureIp: ipAddress ?? null } : {}),
        },
      });
      if (updated.count !== 1) throw new BadRequestException("This form was just completed.");
      if (Object.keys(chart).length) await tx.patient.update({ where: { id: submission.patientId }, data: chart });
      await recordAudit(tx, user, "FORM_COMPLETED", "FormSubmission", submission.id, {
        details: { byPatient: user.role === UserRole.PATIENT, signed: Boolean(signed), chartFields: Object.keys(chart) },
        ipAddress,
      });
    });
    if (user.role === UserRole.PATIENT) {
      const patient = await this.prisma.patient.findFirst({ where: { id: submission.patientId }, select: { firstName: true, lastName: true } });
      await this.notifications.notifyRoles(user.organizationId, [UserRole.RECEPTIONIST], {
        type: "FORM_COMPLETED",
        title: `${patient?.firstName ?? "A patient"} ${patient?.lastName ?? ""} completed ${(submission.templateSnapshot as { name?: string }).name ?? "a form"}`,
        link: `/dashboard/patients/${submission.patientId}/forms`,
      });
    }
    return this.prisma.formSubmission.findFirstOrThrow({ where: { id: submission.id }, select: SUBMISSION_SELECT });
  }

  private async ownPatient(user: AuthenticatedUser) {
    if (user.role !== UserRole.PATIENT) throw new ForbiddenException("This view is for patients.");
    const patient = await this.prisma.patient.findFirst({ where: { userId: user.id, organizationId: user.organizationId }, select: { id: true } });
    if (!patient) throw new NotFoundException("Your portal account isn't linked to a patient record yet. Contact the practice.");
    return patient;
  }
}
