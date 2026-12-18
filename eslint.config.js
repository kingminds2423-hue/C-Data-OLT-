import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: ['dist/**/*', 'dev-dist/**/*', 'node_modules/**/*', '.gmp_cache/**/*', 'public/assets/aistudio/**/*'],
  },
  firebaseRulesPlugin.configs['flat/recommended'],
];
