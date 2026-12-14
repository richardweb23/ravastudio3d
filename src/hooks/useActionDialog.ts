import { createContext, useContext } from "react";

export type ActionOptions = {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
};

export type InputOptions = ActionOptions & {
  inputLabel: string;
  initialValue?: string;
  inputMode?: "decimal" | "text";
  required?: boolean;
};

export const ActionDialogContext = createContext<{
  confirmAction: (options: ActionOptions) => Promise<boolean>;
  requestValue: (options: InputOptions) => Promise<string | null>;
} | null>(null);

export function useActionDialog() {
  const context = useContext(ActionDialogContext);
  if (!context) throw new Error("O diálogo precisa de ActionDialogProvider.");
  return context;
}
