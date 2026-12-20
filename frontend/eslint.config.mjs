import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

/**
 * ESLint-ratchet i18n (ADR-030 §2.7): каталоги, які вже мігрували на `@/lib/i18n`. У них заборонені зашиті
 * `uk-UA`/`pl-PL`, `₴`/`zł` і кириличні рядки. Додавайте каталог у цей список у задачі його міграції.
 */
const MIGRATED_DIRS = [
  // Каталог або окремий файл (.ts/.tsx).
  "features/beauty-admin/inventory",
  "features/beauty-admin/components/inventory-alerts-screen.tsx",
  "features/beauty-admin/components/inventory-batches-screen.tsx",
  "features/beauty-admin/components/inventory-categories-screen.tsx",
  "features/beauty-admin/components/inventory-movements-screen.tsx",
  "features/beauty-admin/components/inventory-operation-dialog.tsx",
  "features/beauty-admin/components/inventory-orders-screen.tsx",
  "features/beauty-admin/components/inventory-parts.tsx",
  "features/beauty-admin/components/inventory-product-form.tsx",
  "features/beauty-admin/components/inventory-product-images.tsx",
  "features/beauty-admin/components/inventory-products-screen.tsx",
  "features/beauty-admin/components/inventory-stock-screen.tsx",
  "features/beauty-admin/components/inventory-stocktake-detail.tsx",
  "features/beauty-admin/components/inventory-stocktakes-screen.tsx",
  "features/beauty-admin/components/inventory-suppliers-screen.tsx",
  "features/beauty-admin/components/admin-shell.tsx",
  "features/beauty-admin/components/calendar-screen.tsx",
  "features/beauty-admin/components/clients-screens.tsx",
  "features/beauty-admin/components/client-confirmed-badge.tsx",
  "features/beauty-admin/components/client-phone-card.tsx",
  "features/beauty-admin/components/contact-preferences-card.tsx",
  "features/beauty-admin/components/marketing-consent-card.tsx",
  "features/beauty-admin/components/coupon-badge.tsx",
  "features/beauty-admin/components/reminder-points.tsx",
  "features/beauty-admin/components/services-screen.tsx",
  "features/beauty-admin/components/service-cost-editor.tsx",
  "features/beauty-admin/components/service-form.tsx",
  "features/beauty-admin/components/service-materials-editor.tsx",
  "features/beauty-admin/components/category-color-picker.tsx",
  "features/beauty-admin/components/category-combobox.tsx",
  "features/beauty-admin/components/category-picker.tsx",
  "features/beauty-admin/components/campaign-detail.tsx",
  "features/beauty-admin/components/campaign-wizard.tsx",
  "features/beauty-admin/components/campaign-wizard-review.tsx",
  "features/beauty-admin/components/campaign-wizard-steps.tsx",
  "features/beauty-admin/components/campaigns-screen.tsx",
  "features/beauty-admin/components/marketing-notices.tsx",
  "features/beauty-admin/marketing",
  "features/beauty-admin/components/promo-access.tsx",
  "features/beauty-admin/components/promo-form.tsx",
  "features/beauty-admin/components/promo-lists.tsx",
  "features/beauty-admin/components/promos-screen.tsx",
  "features/beauty-admin/cancellation.ts",
  "features/beauty-admin/service-costs.ts",
  "features/beauty-admin/service-create.ts",
  "features/beauty-admin/use-i18n-helpers.ts",
  "features/beauty-admin/components/ui.tsx",
  "features/beauty-admin/components/ai-confirm-dialog.tsx",
  "features/beauty-admin/components/staff-absences.tsx",
  "features/beauty-admin/components/staff-parts.tsx",
  "features/beauty-admin/components/staff-screens.tsx",
  "features/beauty-admin/components/team-invite-panel.tsx",
  "features/beauty-admin/components/team-screen.tsx",
  "features/beauty-admin/components/access-audit.tsx",
  "features/beauty-admin/components/access-dialogs.tsx",
  "features/beauty-admin/components/access-editor.tsx",
  "features/beauty-admin/components/user-access-card.tsx",
  "features/beauty-admin/components/location-detail.tsx",
  "features/beauty-admin/components/location-form.tsx",
  "features/beauty-admin/components/location-invite-link.tsx",
  "features/beauty-admin/components/location-logo.tsx",
  "features/beauty-admin/components/locations-screen.tsx",
  "features/beauty-admin/components/closed-days.tsx",
  "features/beauty-admin/components/settings-screen.tsx",
  "features/beauty-admin/components/onboarding-checklist.tsx",
  "features/beauty-admin/components/telegram-link-card.tsx",
  "features/beauty-admin/components/telegram-notifications-screen.tsx",
  "features/beauty-admin/components/top-bar.tsx",
  "features/beauty-admin/components/feedback-dialog.tsx",
  "features/beauty-admin/working-hours.ts",
  "features/beauty-admin/location-hours.ts",
  "features/beauty-admin/closed-days.ts",
  "features/beauty-admin/locations-logic.ts",
  "features/beauty-admin/team/logic.ts",
  "features/beauty-admin/feedback.ts",
  "features/beauty-admin/components/inbox-screen.tsx",
  "features/beauty-admin/components/inbox-thread.tsx",
  "features/beauty-admin/components/channels-screen.tsx",
  "features/beauty-admin/components/channel-preview.ts",
  "features/beauty-admin/components/calls-screen.tsx",
  "features/beauty-admin/components/reminder-settings-section.tsx",
  "features/beauty-admin/components/ai-actions-menu.tsx",
  "features/beauty-admin/components/ai-contexts.ts",
  "features/beauty-admin/components/ai-key-field.tsx",
  "features/beauty-admin/components/ai-role-block.tsx",
  "features/beauty-admin/components/ai-screen.tsx",
  "features/beauty-admin/components/ai-settings-section.tsx",
  "features/beauty-admin/components/ai-usage.tsx",
  "features/beauty-admin/inbox-logic.ts",
  "features/beauty-admin/reminders.ts",
  "features/beauty-admin/phone.ts",
  "features/beauty-admin/ai-settings/messages.ts",
  "features/beauty-admin/ai-settings/prompt.ts",
  "features/beauty-admin/analytics",
  "features/beauty-admin/components/analytics",
  "features/beauty-admin/components/overview",
  "features/beauty-admin/components/overview-screen.tsx",
  "features/beauty-admin/components/analytics-screen.tsx",
  "features/beauty-admin/components/analytics-parts.tsx",
  "features/beauty-admin/components/analytics-details-panel.tsx",
  "features/beauty-admin/components/my-revenue-card.tsx",
  "features/beauty-auth/components/business-picker.tsx",
  "features/beauty-auth/components/business-switcher.tsx",
  "features/beauty-auth/components/owner-invite-screen.tsx",
  "features/beauty-auth/components/auth-provider.tsx",
  "features/beauty-auth/errors.ts",
  "features/beauty-auth/permissions.ts",
  "features/beauty-auth/types.ts",
  "features/beauty-auth/use-error-text.ts",
  "features/beauty-auth/components/auth-card.tsx",
  "features/beauty-auth/components/login-form.tsx",
  "features/beauty-auth/components/forgot-password-form.tsx",
  "features/beauty-auth/components/reset-password-form.tsx",
  "features/beauty-auth/components/accept-invite-form.tsx",
];

const HARDCODED_FORMAT = String.raw`/uk-UA|pl-PL|₴|zł/`;
const CYRILLIC = String.raw`/[А-Яа-яЇїІіЄєҐґ]/`;

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
  {
    // Бібліотека i18n підключається лише через фасад `@/lib/i18n`.
    files: ["**/*.{ts,tsx,mjs}"],
    ignores: ["lib/i18n/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["use-intl", "use-intl/*", "next-intl", "next-intl/*"],
              message: "Імпортуйте з '@/lib/i18n' (ADR-030 §2.1).",
            },
          ],
        },
      ],
    },
  },
  ...(MIGRATED_DIRS.length
    ? [
        {
          files: MIGRATED_DIRS.map((d) => (/\.tsx?$/.test(d) ? d : `${d}/**/*.{ts,tsx}`)),
          ignores: ["**/*.test.*", "**/mock*", "**/demo-seed*"],
          rules: {
            "no-restricted-syntax": [
              "error",
              ...[
                ["Literal", HARDCODED_FORMAT, "Зашиті uk-UA/pl-PL/₴/zł заборонені: використовуйте useFormat()."],
                ["TemplateElement", HARDCODED_FORMAT, "Зашиті uk-UA/pl-PL/₴/zł заборонені: використовуйте useFormat()."],
                ["Literal", CYRILLIC, "Кириличний текст має бути у messages/uk (useT)."],
                ["TemplateElement", CYRILLIC, "Кириличний текст має бути у messages/uk (useT)."],
                ["JSXText", CYRILLIC, "Кириличний текст має бути у messages/uk (useT)."],
              ].map(([type, re, message]) => ({
                selector: `${type}[${type === "TemplateElement" ? "value.raw" : "value"}=${re}]`,
                message,
              })),
            ],
          },
        },
      ]
    : []),
]);

export default eslintConfig;
