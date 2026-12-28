import parser from '@babel/eslint-parser';
import hooks from 'eslint-plugin-react-hooks';
import a11y from 'eslint-plugin-jsx-a11y';
export default [{
  ignores: ['dist/**', 'node_modules/**', '**/*.test.*', '**/test/**'],
}, {
  files: ['src/**/*.{ts,js}'],
  languageOptions: {
    parser,
    parserOptions: { requireConfigFile: false, babelOptions: { babelrc: false, configFile: false, parserOpts: { plugins: ['typescript'] } } },
  },
  plugins: { 'react-hooks': hooks, 'jsx-a11y': a11y },
  rules: { ...a11y.configs.recommended.rules, 'react-hooks/rules-of-hooks': 'error', 'react-hooks/exhaustive-deps': 'warn' },
}, {
  files: ['src/**/*.{tsx,jsx}'],
  languageOptions: {
    parser,
    parserOptions: { requireConfigFile: false, babelOptions: { babelrc: false, configFile: false, parserOpts: { plugins: ['typescript', 'jsx'] } }, ecmaFeatures: { jsx: true } },
  },
  plugins: { 'react-hooks': hooks, 'jsx-a11y': a11y },
  rules: { ...a11y.configs.recommended.rules, 'react-hooks/rules-of-hooks': 'error', 'react-hooks/exhaustive-deps': 'warn' },
}];
