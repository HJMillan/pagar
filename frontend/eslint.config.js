import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import globals from "globals";
import tseslint from "typescript-eslint";

const literalColorPattern =
  "/(^|[^a-zA-Z0-9_-])#[0-9a-fA-F]{3,8}\\b|\\b(rgb|rgba|hsl|hsla|oklch)\\s*\\(/";

export default tseslint.config(
  {
    ignores: ["dist", "node_modules", "src/services/api/schema.d.ts"],
  },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.browser,
    },
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
      "no-restricted-syntax": [
        "error",
        {
          selector: `Literal[value=${literalColorPattern}]`,
          message:
            "Prohibidos colores literales (hex/rgb/hsl/oklch) en componentes. Usá tokens CSS semánticos de src/styles/tokens.css.",
        },
        {
          selector: `TemplateElement[value.raw=${literalColorPattern}]`,
          message:
            "Prohibidos colores literales (hex/rgb/hsl/oklch) en componentes. Usá tokens CSS semánticos de src/styles/tokens.css.",
        },
        {
          selector:
            "JSXAttribute[name.name='style'] ObjectExpression > Property[key.name=/^(color|backgroundColor|borderColor|fill|stroke)$/]",
          message:
            "Prohibidos estilos inline de color en JSX. Usá clases Tailwind basadas en tokens CSS.",
        },
      ],
    },
  },
  {
    files: ["src/components/ui/**/*.{ts,tsx}"],
    rules: {
      "react-refresh/only-export-components": "off",
    },
  },
);
