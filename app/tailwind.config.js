import defaultTheme from 'tailwindcss/defaultTheme';
import plugin from 'tailwindcss/plugin';

// The values are in src/app.css; DESIGN.md says what each one is for.
const v = (name) => `rgb(var(--color-${name}) / <alpha-value>)`;

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./src/**/*.{html,js,svelte,ts}'],
  theme: {
    extend: {
      colors: {
        'action-soft': v('action-soft'),
        'action-border': v('action-border'),
        'panel': v('panel'),
        'panel-muted': v('panel-muted'),
        'panel-line': v('panel-line'),
        'field-line': v('field-line'),
        'field-strong': v('field-strong'),
        'heading': v('heading'),
        'divider': v('divider'),
        'success-soft': v('success-soft'),
        'success-line': v('success-line'),
        'success-border': v('success-border'),
        'success-mark': v('success-mark'),
        'warning-soft': v('warning-soft'),
        'warning-line': v('warning-line'),
        'warning-border': v('warning-border'),
        'warning-mark': v('warning-mark'),
        'warning': v('warning'),
        'warning-heading': v('warning-heading'),
        'error-line': v('error-line'),
        'error-border': v('error-border'),
        'error-emphasis': v('error-emphasis'),
        action: { DEFAULT: v('action'), hover: v('action-hover'), tint: v('action-tint'), line: v('action-line') },
        'on-action': v('on-action'),
        surface: v('surface'),
        card: v('card'),
        line: v('line'),
        text: { DEFAULT: v('text'), strong: v('text-strong'), muted: v('text-muted') },
        success: { DEFAULT: v('success'), strong: v('success-strong'), tint: v('success-tint') },
        warning: { strong: v('warning-strong'), tint: v('warning-tint') },
        error: { DEFAULT: v('error'), tint: v('error-tint') },
        info: { strong: v('info-strong'), tint: v('info-tint') }
      },
      fontFamily: { sans: ['Inter', ...defaultTheme.fontFamily.sans] }
    }
  },
  // cards: a table too wide for its place, shown as cards (src/lib/content/table-width.ts)
  plugins: [plugin(({ addVariant }) => addVariant('cards', ['.cards-always &', '@media (max-width: 767px) { .cards-phone & }']))]
};
