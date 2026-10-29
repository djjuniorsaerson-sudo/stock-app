/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: { extend: { colors: { ink: '#17201d', brand: { 50:'#eef6f2', 100:'#d9ebe3', 600:'#226b58', 700:'#195343', 800:'#173f35' } }, boxShadow: { quiet: '0 1px 3px rgba(20, 32, 28, .08)' } } },
  plugins: []
}

