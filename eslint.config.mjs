import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: ['dist/**/*', 'node_modules/**/*', 'src/**/*', 'server/**/*', 'api/**/*', 'shared/**/*'],
  },
  firebaseRulesPlugin.configs['flat/recommended'],
];
