/**
 * TOOL CONFIGURATION
 *
 * Update these values for each new tool.
 * This is the single source of truth for tool-specific settings.
 */

export const TOOL_CONFIG = {
  /** Display name of the tool */
  name: 'Cron Expression Generator',

  /** Short tagline */
  tagline: 'Build and understand cron expressions visually',

  /** Full URL of the deployed tool */
  url: 'https://free-cron-generator.codama.dev/',

  /** localStorage key prefix to avoid collisions between tools */
  storagePrefix: 'codama-cron-generator',
} as const
