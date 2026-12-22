/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
        serif: ['Georgia', 'Times New Roman', 'serif'],
      },
      colors: {
        navy: {
          950: '#020617',
          900: '#0F172A',
          800: '#1E293B',
          700: '#334155',
        },
        gold: {
          DEFAULT: '#C6A75E',
          light: '#D9C287',
          dark: '#A8893D',
        },
        surface: {
          light: '#F8FAFC',
          card: '#FFFFFF',
          dark: '#0B1120',
          darkCard: '#111A2E',
        },
      },
      boxShadow: {
        card: '0 1px 2px rgba(15, 23, 42, 0.04), 0 1px 3px rgba(15, 23, 42, 0.06)',
        elevated: '0 8px 24px -6px rgba(15, 23, 42, 0.12)',
      },
    },
  },
  plugins: [],
};
