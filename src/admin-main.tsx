import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import AdminApp from "./AdminApp.tsx";
import ActionDialogProvider from "./components/ui/ActionDialogProvider";
import "./admin.css";
import "./admin-fields.css";
import "./consignacao.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ActionDialogProvider>
      <AdminApp />
    </ActionDialogProvider>
  </StrictMode>,
);
