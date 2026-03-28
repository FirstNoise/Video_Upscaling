/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
    "./dialogs/**/*.{html,ts,tsx}", // ✅ 설정창 포함
    "./components/**/*.{js,ts,jsx,tsx}",   // ← 이 줄 추가 (중요)
  ],
  theme: {
    extend: {},
  },
  plugins: [],
};
