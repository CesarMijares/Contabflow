"use client"

import * as React from "react"
import { AlertTriangle, CheckCircle2, XCircle } from "lucide-react"

import { useToast } from "@/hooks/use-toast"
import { toastDuration } from "@/lib/toast-policy"
import {
  Toast,
  ToastClose,
  ToastDescription,
  ToastProvider,
  ToastTitle,
  ToastViewport,
} from "@/components/ui/toast"

const ESTILO = {
  default: { Icon: CheckCircle2, icon: "text-green-600", bar: "bg-green-600" },
  warning: { Icon: AlertTriangle, icon: "text-amber-600", bar: "bg-amber-500" },
  destructive: { Icon: XCircle, icon: "text-red-600", bar: "bg-red-600" },
} as const

type ToastItem = ReturnType<typeof useToast>["toasts"][number]

function ToastCard({ item }: { item: ToastItem }) {
  const { id: _id, title, description, action, createdAt: _createdAt, ...props } = item
  const [pausado, setPausado] = React.useState(false)
  const variant = props.variant ?? "default"
  const duration = toastDuration(item)
  const { Icon, icon, bar } = ESTILO[variant]

  return (
    <Toast
      {...props}
      duration={duration}
      type={variant === "destructive" ? "foreground" : "background"}
      onPause={() => setPausado(true)}
      onResume={() => setPausado(false)}
    >
      <Icon className={`h-5 w-5 shrink-0 ${icon}`} aria-hidden="true" />
      <div className="grid min-w-0 flex-1 gap-1">
        {title && <ToastTitle>{title}</ToastTitle>}
        {description && <ToastDescription>{description}</ToastDescription>}
        {action}
      </div>
      <ToastClose aria-label="Cerrar aviso" />
      {Number.isFinite(duration) && (
        // Tiempo que le queda al aviso. Se detiene junto con el temporizador, al pasar el mouse.
        <span
          aria-hidden="true"
          data-toast-bar=""
          className={`absolute inset-x-0 bottom-0 h-1 origin-left animate-toast-bar motion-reduce:hidden group-hover/avisos:[animation-play-state:paused] group-focus-within/avisos:[animation-play-state:paused] ${bar}`}
          style={{ animationDuration: `${duration}ms`, ...(pausado ? { animationPlayState: "paused" } : {}) }}
        />
      )}
    </Toast>
  )
}

export function Toaster() {
  const { toasts } = useToast()

  return (
    <ToastProvider label="Aviso">
      {toasts.map((item) => (
        <ToastCard key={item.id} item={item} />
      ))}
      <ToastViewport label="Avisos ({hotkey})" />
    </ToastProvider>
  )
}
