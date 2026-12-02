// The CSS checks the plugin directory runs on every release, run here first: the
// directory's own rules, without the formatting rules of the standard config it extends,
// which the directory does not report.
import obsidian from 'stylelint-config-obsidianmd';

export default {
  plugins: obsidian.plugins,
  rules: obsidian.rules,
};
