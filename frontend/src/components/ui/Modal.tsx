"use client";

import type { ReactNode } from "react";
import { Dialog } from "@/shared/ui/Dialog";

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: ReactNode | string;
  size?: "md" | "lg" | "xl" | "2xl";
  children: ReactNode;
}

export function Modal({ isOpen, onClose, title, size = "md", children }: ModalProps) {
  return (
    <Dialog open={isOpen} onClose={onClose} title={title} size={size}>
      {children}
    </Dialog>
  );
}
