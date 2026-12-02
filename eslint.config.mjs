// The checks the plugin directory runs on every release, run here instead, so a failure is
// seen before it is published rather than after.
import { defineConfig, globalIgnores } from 'eslint/config';
import obsidianmd from 'eslint-plugin-obsidianmd';

export default defineConfig([
  globalIgnores(['node_modules', 'main.js', 'styles.css', 'release', 'docs', 'scripts', 'esbuild.config.mjs']),
  ...obsidianmd.configs.recommended,
  {
    languageOptions: {
      parserOptions: { projectService: { allowDefaultProject: ['eslint.config.*'] } },
    },
  },
  {
    // The directory's scan is stricter than the published rule: it also counts a style
    // cleared with '' as a static one. Undo a class with removeClass, an inline value with
    // style.removeProperty().
    files: ['src/**/*.ts'],
    rules: {
      'no-restricted-syntax': ['error',
        {
          selector: "AssignmentExpression[left.object.property.name='style'][right.type='Literal']",
          message: 'A fixed style value belongs in a class. To clear one, use removeClass or style.removeProperty().',
        },
        {
          selector: "CallExpression[callee.property.name='setProperty'][callee.object.property.name='style'][arguments.1.type='Literal']",
          message: 'A fixed style value belongs in a class. To clear one, use style.removeProperty().',
        },
      ],
    },
  },
]);
