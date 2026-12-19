import type { Config } from 'tailwindcss';
const config: Config = {
  content: ['./app/**/*.{js,ts,jsx,tsx,mdx}', './components/**/*.{js,ts,jsx,tsx,mdx}'],
  theme: { extend: { colors: { ink: '#080a12', panel: '#10131e', muted: '#8d93a8', violet: '#8b5cf6', cyan: '#22d3ee' }, fontFamily: { sans: ['var(--font-inter)'], display: ['var(--font-sora)'] } } },
  plugins: [],
};
export default config;
