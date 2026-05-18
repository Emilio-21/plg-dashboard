/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './app/**/*.{ts,tsx}',
    './components/**/*.{ts,tsx}',
  ],
  theme: {
    extend: {
      colors: {
        bg:         'var(--bg)',
        'bg-2':     'var(--bg-2)',
        surface:    'var(--surface)',
        'surface-2':'var(--surface-2)',
        elevated:   'var(--elevated)',
        hairline:   'var(--hairline)',
        'hairline-strong': 'var(--hairline-strong)',
        fg:         'var(--fg)',
        'fg-2':     'var(--fg-2)',
        muted:      'var(--muted)',
        'muted-2':  'var(--muted-2)',
        dim:        'var(--dim)',
        green:      'var(--green)',
        'green-fg': 'var(--green-fg)',
        yellow:     'var(--yellow)',
        'yellow-fg':'var(--yellow-fg)',
        red:        'var(--red)',
        'red-fg':   'var(--red-fg)',
        blue:       'var(--blue)',
        'blue-fg':  'var(--blue-fg)',
        gray:       'var(--gray)',
        'gray-fg':  'var(--gray-fg)',
      },
      fontFamily: {
        display: ['var(--font-display)', 'serif'],
        sans:    ['var(--font-sans)', 'system-ui', 'sans-serif'],
        mono:    ['var(--font-mono)', 'ui-monospace', 'monospace'],
      },
    },
  },
  plugins: [],
};
