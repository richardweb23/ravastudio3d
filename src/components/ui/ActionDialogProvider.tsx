import { useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ActionDialogContext, type ActionOptions, type InputOptions } from "../../hooks/useActionDialog";

type Request = {
  options: ActionOptions | InputOptions;
  resolve: (value: string | null) => void;
};

export default function ActionDialogProvider({ children }: { children: ReactNode }) {
  const [current, setCurrent] = useState<Request | null>(null);
  const pending = useRef<Request | null>(null);
  const actions = useMemo(() => {
    function open(options: Request["options"]) {
      return new Promise<string | null>(resolve => {
        // Uma segunda tentativa enquanto a confirmação está aberta não repete a operação.
        if (pending.current) return resolve(null);
        pending.current = { options, resolve };
        setCurrent(pending.current);
      });
    }
    return {
      confirmAction: async (options: ActionOptions) => (await open(options)) !== null,
      requestValue: (options: InputOptions) => open(options),
    };
  }, []);

  function finish(request: Request, answer: string | null) {
    if (pending.current !== request) return;
    pending.current = null;
    setCurrent(null);
    request.resolve(answer);
  }

  useLayoutEffect(() => () => {
    pending.current?.resolve(null);
    pending.current = null;
  }, []);

  return <ActionDialogContext.Provider value={actions}>
    {children}
    {current && <ActionDialog request={current} onAnswer={finish} />}
  </ActionDialogContext.Provider>;
}

function ActionDialog({ request, onAnswer }: {
  request: Request;
  onAnswer: (request: Request, answer: string | null) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const backdrop = useRef(false);
  const titleId = useId();
  const messageId = useId();
  const options = request.options;
  const input = "inputLabel" in options ? options : null;
  const cancel = () => onAnswer(request, null);

  useLayoutEffect(() => {
    const node = dialog.current!;
    const previous = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    node.showModal();
    if (field.current) {
      field.current.focus();
      field.current.select();
    } else cancelButton.current?.focus();
    return () => {
      node.close();
      document.body.style.overflow = overflow;
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, [request]);

  return <dialog ref={dialog} className="panel modal-card action-dialog"
    aria-labelledby={titleId} aria-describedby={options.message ? messageId : undefined}
    onCancel={event => { event.preventDefault(); cancel(); }}
    onPointerDown={event => { backdrop.current = event.target === event.currentTarget; }}
    onClick={event => {
      if (backdrop.current && event.target === event.currentTarget) cancel();
      backdrop.current = false;
    }}>
    <form className="form" onSubmit={event => {
      event.preventDefault();
      onAnswer(request, field.current?.value ?? "");
    }}>
      <div className="modal-heading">
        <h2 id={titleId}>{options.title}</h2>
        <button type="button" className="close-modal" aria-label="Fechar" onClick={cancel}>×</button>
      </div>
      {options.message && <p id={messageId}>{options.message}</p>}
      {input && <label>{input.inputLabel}
        <input ref={field} defaultValue={input.initialValue ?? ""} inputMode={input.inputMode}
          required={input.required} autoComplete="off" />
      </label>}
      <div className="actions">
        <button type="button" ref={cancelButton} onClick={cancel}>{options.cancelLabel ?? "Cancelar"}</button>
        <button type="submit" className={options.destructive ? "primary destructive" : "primary"}>
          {options.confirmLabel ?? "Confirmar"}
        </button>
      </div>
    </form>
  </dialog>;
}
