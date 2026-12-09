import Swal from "sweetalert2";
import { useEffect, useRef } from "react";
import { uiText } from "./i18n";
import "./workspace-alerts.css";

function motionOptions() {
  const reduced = document.documentElement.dataset.reducedMotion === "true" ||
    window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  return reduced ? { showClass: { popup: "" }, hideClass: { popup: "" } } : {};
}

export function useWorkspaceConfirmation() {
  const popup = useRef(null);
  useEffect(() => () => {
    if (popup.current && Swal.getPopup() === popup.current) Swal.close();
  }, []);

  return options => {
    const result = confirmWorkspaceAction(options);
    popup.current = Swal.getPopup();
    return result;
  };
}

function confirmWorkspaceAction(options) {
  return Swal.fire({
    heightAuto: false,
    allowOutsideClick: false,
    allowEscapeKey: () => !Swal.isLoading(),
    showCancelButton: true,
    focusCancel: true,
    cancelButtonText: uiText("Cancel"),
    buttonsStyling: false,
    customClass: {
      popup: "workspace-alert",
      confirmButton: "workspace-alert-confirm",
      cancelButton: "workspace-alert-cancel",
    },
    ...motionOptions(),
    ...options,
  });
}

export function showWorkspaceValidation(message) {
  if (!Swal.getValidationMessage()) return;
  const text = document.createElement("span");
  text.textContent = message;
  Swal.showValidationMessage(text.innerHTML);
}

export function showWorkspaceSuccess(title) {
  void Swal.fire({
    toast: true,
    position: "top-end",
    heightAuto: false,
    icon: "success",
    titleText: title,
    timer: 3000,
    showConfirmButton: false,
    customClass: { popup: "workspace-alert-toast" },
    ...motionOptions(),
  });
}
