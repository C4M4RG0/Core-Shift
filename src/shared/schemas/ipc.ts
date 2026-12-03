import { z } from 'zod';
import { HISTORY_POINTS_OPTIONS, MONITOR_INTERVALS_MS } from '../constants/app';

/**
 * Esquemas de validação dos parâmetros recebidos via IPC.
 * Todo handler do processo principal valida a entrada com um destes esquemas.
 */

export const optimizationIdSchema = z
  .string()
  .min(3)
  .max(96)
  .regex(/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/, 'Identificador inválido');

export const optimizationIdListSchema = z.array(optimizationIdSchema).min(1).max(200);

export const detectArgsSchema = z
  .object({ ids: optimizationIdListSchema.optional() })
  .strict()
  .optional();

export const simulateArgsSchema = z.object({ ids: optimizationIdListSchema }).strict();

export const hexColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export const settingsPatchSchema = z
  .object({
    theme: z.enum(['dark', 'light', 'system']),
    accent: hexColorSchema,
    monitorIntervalMs: z
      .number()
      .int()
      .refine((v) => (MONITOR_INTERVALS_MS as readonly number[]).includes(v), 'Intervalo não permitido'),
    historyPoints: z
      .number()
      .int()
      .refine((v) => (HISTORY_POINTS_OPTIONS as readonly number[]).includes(v), 'Histórico não permitido'),
    sidebarCollapsed: z.boolean(),
    closeToTray: z.boolean(),
    startMinimized: z.boolean(),
    reducedMotion: z.boolean()
  })
  .partial()
  .strict();

export const settingsFileSchema = z
  .object({
    schemaVersion: z.literal(1),
    language: z.literal('pt-BR'),
    theme: z.enum(['dark', 'light', 'system']),
    accent: hexColorSchema,
    monitorIntervalMs: z.number().int().min(500).max(10000),
    historyPoints: z.number().int().min(30).max(600),
    sidebarCollapsed: z.boolean(),
    closeToTray: z.boolean(),
    startMinimized: z.boolean(),
    reducedMotion: z.boolean()
  })
  .strict();

export const autostartArgsSchema = z.object({ enabled: z.boolean() }).strict();

export const openExternalArgsSchema = z.object({ url: z.string().url().max(2048) }).strict();

export const logsListArgsSchema = z
  .object({
    limit: z.number().int().min(1).max(1000).default(200),
    level: z.enum(['debug', 'info', 'warn', 'error']).optional()
  })
  .strict()
  .optional();

export const operationsListArgsSchema = z
  .object({ limit: z.number().int().min(1).max(500).default(100) })
  .strict()
  .optional();

export const emptyArgsSchema = z.undefined().or(z.null()).or(z.object({}).strict());
