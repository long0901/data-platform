"use client";

import React, { useState, useEffect, useRef, useMemo } from "react";
import { usePathname } from "next/navigation";
import { Bot, Send, ShieldCheck, ArrowRight, Loader2, Settings, Sparkles, Terminal, UserPlus, Users, X, Plus, Square, Pencil } from "lucide-react";
import { AIPlatformResponse, apiGatewayQuery, apiGetModelConfig, apiUpdateModelConfig } from "@/lib/api";
import { EvidencePanel } from "@/components/ai/EvidencePanel";
import { ModelConfigDialog, ModelConfig } from "@/components/ai/ModelConfigDialog";
import { MarkdownContent } from "@/components/ui/MarkdownContent";
import { PlatformActionCard } from "@/components/ai/PlatformActionCard";
import { getDomainAdapterForRoute } from "@/lib/aiDomainRegistry";

interface GlobalAssistantDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  initialDomain?: "workspace" | "ingestion" | "dbt" | "pipelines" | "access" | "vectors";
  entityContext?: {
    id: string;
    type: string;
  };
}

interface MessageItem {
  id: string;
  role: "user" | "assistant";
  content: string;
  responsePayload?: AIPlatformResponse;
}

const DOMAIN_PROMPTS: Record<string, string[]> = {
  pipelines: [
    "Check failed Airflow task logs for pipeline",
    "How to re-trigger a failed DAG run",
    "Explain DAG dependency between dlt sources and dbt models",
  ],
  ingestion: [
    "Validate schema contract for source files",
    "Fix composite primary key definition in dlt source",
    "Explain difference between raw and raw_smoke schema",
  ],
  dbt: [
    "Audit dbt model lineage dependencies",
    "Add Postgres btree index to dwh model",
    "Fix incremental model unique key configuration",
  ],
  workspace: [
    "Explain changes in the active declarative zipper diff",
    "Validate resource definitions in bundle manifest",
    "Suggest optimizations for sources and model specs",
  ],
  access: [
    "How to configure Row-Level Security (RLS) for branch entities",
    "How to monitor active database connections and terminate leaks",
    "List all custom users and their schema layer permissions",
    "Step-by-step guide: How to provision a new BI reporting user",
  ],
  vectors: [
    "Evaluate embedding profile configurations",
    "Check pgvector index status in PostgreSQL",
    "Recommend vector embedding dimensions",
  ],
};

interface SlashCommand {
  id: string;
  command: string;
  label: string;
  description: string;
  usage: string;
  actionType: "reset" | "submit" | "prefill";
}

const GLOBAL_COMMANDS: SlashCommand[] = [
  {
    id: "new",
    command: "/new",
    label: "/new",
    description: "Start a new session and clear conversation history",
    usage: "/new",
    actionType: "reset",
  },
];

const DOMAIN_COMMANDS: Record<string, SlashCommand[]> = {
  access: [
    {
      id: "create",
      command: "/create",
      label: "/create [username]",
      description: "Provision a new database user account",
      usage: "/create <username> [role]",
      actionType: "prefill",
    },
    {
      id: "grant",
      command: "/grant",
      label: "/grant <user> <entity> [role]",
      description: "Grant Row-Level Security (RLS) entity scope",
      usage: "/grant <user> <entity> [viewer|analyst|manager]",
      actionType: "prefill",
    },
    {
      id: "sessions",
      command: "/sessions",
      label: "/sessions",
      description: "Inspect and terminate active or leaked PostgreSQL connections",
      usage: "/sessions",
      actionType: "submit",
    },
    {
      id: "list",
      command: "/list",
      label: "/list",
      description: "List all database roles and user accounts",
      usage: "/list",
      actionType: "submit",
    },
    {
      id: "info",
      command: "/info",
      label: "/info <role>",
      description: "Inspect schema privileges and access policy for a role",
      usage: "/info <role>",
      actionType: "prefill",
    },
  ],
  pipelines: [
    {
      id: "create",
      command: "/create",
      label: "/create <pipeline_name>",
      description: "Create a new ingestion pipeline",
      usage: "/create <name>",
      actionType: "prefill",
    },
    {
      id: "list",
      command: "/list",
      label: "/list",
      description: "List scheduled and ad-hoc batch pipelines",
      usage: "/list",
      actionType: "submit",
    },
    {
      id: "info",
      command: "/info",
      label: "/info <pipeline_name>",
      description: "Inspect pipeline execution status and DAG details",
      usage: "/info <name>",
      actionType: "prefill",
    },
  ],
  ingestion: [
    {
      id: "create",
      command: "/create",
      label: "/create <source_name>",
      description: "Configure a new source or landing dataset",
      usage: "/create <source>",
      actionType: "prefill",
    },
    {
      id: "list",
      command: "/list",
      label: "/list",
      description: "List loaded sources and staging tables",
      usage: "/list",
      actionType: "submit",
    },
    {
      id: "info",
      command: "/info",
      label: "/info <source_name>",
      description: "Inspect source schema and package metrics",
      usage: "/info <source>",
      actionType: "prefill",
    },
  ],
  dbt: [
    {
      id: "create",
      command: "/create",
      label: "/create <model_name>",
      description: "Scaffold a new transformation model",
      usage: "/create <model>",
      actionType: "prefill",
    },
    {
      id: "list",
      command: "/list",
      label: "/list",
      description: "List dbt models across staging, dwh, and mart layers",
      usage: "/list",
      actionType: "submit",
    },
    {
      id: "info",
      command: "/info",
      label: "/info <model_name>",
      description: "Inspect model lineage and compilation manifest",
      usage: "/info <model>",
      actionType: "prefill",
    },
  ],
  workspace: [
    {
      id: "create",
      command: "/create",
      label: "/create <resource>",
      description: "Create new resource (pipeline, model, source, or let AI infer context)",
      usage: "/create <pipeline|model|source> <name>",
      actionType: "prefill",
    },
    {
      id: "list",
      command: "/list",
      label: "/list",
      description: "List Declarative Bundle resources in the current workspace",
      usage: "/list",
      actionType: "submit",
    },
    {
      id: "info",
      command: "/info",
      label: "/info <name>",
      description: "Inspect metadata, schema, or open corresponding file in Monaco Editor",
      usage: "/info <name>",
      actionType: "prefill",
    },
    {
      id: "plan",
      command: "/plan",
      label: "/plan",
      description: "Explain Zipper Diff mechanism and Declarative Plan & Apply lifecycle",
      usage: "/plan",
      actionType: "submit",
    },
  ],
};

function getAvailableCommands(domain: string): SlashCommand[] {
  const domainCmds = DOMAIN_COMMANDS[domain] || DOMAIN_COMMANDS.workspace;
  return [...GLOBAL_COMMANDS, ...domainCmds];
}

export function GlobalAssistantDrawer({
  isOpen,
  onClose,
  initialDomain,
}: GlobalAssistantDrawerProps) {
  const pathname = usePathname();

  // Auto-detect domain based on current route path via static domain registry
  const currentDomain = useMemo(() => {
    if (initialDomain) return initialDomain;
    if (!pathname) return "workspace";
    return getDomainAdapterForRoute(pathname).domain;
  }, [pathname, initialDomain]);

  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [inputValue, setInputValue] = useState("");
  const [loading, setLoading] = useState(false);
  const [modelConfig, setModelConfig] = useState<ModelConfig | null>(null);
  const [isConfigDialogOpen, setIsConfigDialogOpen] = useState(false);
  const [isCheckingConfig, setIsCheckingConfig] = useState(true);
  const [isSwitchingModel, setIsSwitchingModel] = useState(false);
  const [modelSwitchError, setModelSwitchError] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Fetch model connection status on mount or when opened
  useEffect(() => {
    if (!isOpen) return;
    let isMounted = true;

    const fetchConfig = async () => {
      try {
        const data = await apiGetModelConfig();
        if (isMounted) {
          setModelConfig(data);
        }
      } catch (err) {
        console.warn("Could not check model config status:", err);
      } finally {
        if (isMounted) setIsCheckingConfig(false);
      }
    };

    fetchConfig();
    return () => {
      isMounted = false;
    };
  }, [isOpen]);

  const handleModelChange = async (newModel: string) => {
    if (!newModel || newModel === modelConfig?.model || isSwitchingModel) return;
    setIsSwitchingModel(true);
    setModelSwitchError(null);
    try {
      const updated = await apiUpdateModelConfig({
        provider: "groq",
        model: newModel,
      });
      setModelConfig(updated);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to switch model";
      setModelSwitchError(msg);
      console.error("Failed to switch model:", err);
    } finally {
      setIsSwitchingModel(false);
    }
  };

  // Handle Ctrl+K shortcut to toggle drawer
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (isOpen) {
          onClose();
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const lastScrollTopRef = useRef<number>(0);
  const lastMessagesCountRef = useRef<number>(0);

  // Track scroll position via native event listener to guarantee capturing all scroll inputs
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const handleScroll = () => {
      lastScrollTopRef.current = el.scrollTop;
    };
    el.addEventListener("scroll", handleScroll, { passive: true });
    return () => el.removeEventListener("scroll", handleScroll);
  }, []);

  // Auto-scroll to bottom ONLY when a new message arrives (user send or assistant response)
  useEffect(() => {
    if (messages.length > lastMessagesCountRef.current) {
      lastMessagesCountRef.current = messages.length;
      const timer = setTimeout(() => {
        if (scrollContainerRef.current) {
          scrollContainerRef.current.scrollTo({
            top: scrollContainerRef.current.scrollHeight,
            behavior: "smooth",
          });
        }
      }, 100);
      return () => clearTimeout(timer);
    }
  }, [messages.length]);

  // Preserve and restore scroll position when reopening the drawer
  useEffect(() => {
    if (isOpen && scrollContainerRef.current && lastScrollTopRef.current > 0) {
      const savedPos = lastScrollTopRef.current;
      requestAnimationFrame(() => {
        if (scrollContainerRef.current) {
          scrollContainerRef.current.scrollTop = savedPos;
        }
      });
    }
  }, [isOpen]);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [isMenuManuallyOpen, setIsMenuManuallyOpen] = useState(false);
  const [slashSelectedIndex, setSlashSelectedIndex] = useState(0);

  const availableCommands = useMemo(() => getAvailableCommands(currentDomain), [currentDomain]);
  const isSlashOpen = isMenuManuallyOpen || (inputValue.startsWith("/") && !inputValue.includes(" "));

  const filteredSlashCommands = useMemo(() => {
    if (inputValue.startsWith("/")) {
      const query = inputValue.slice(1).toLowerCase().trim();
      if (!query) return availableCommands;
      return availableCommands.filter((cmd) =>
        cmd.command.slice(1).toLowerCase().startsWith(query)
      );
    }
    return availableCommands;
  }, [inputValue, availableCommands]);

  useEffect(() => {
    setSlashSelectedIndex(0);
  }, [filteredSlashCommands.length]);

  const adjustTextareaHeight = () => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    const nextHeight = Math.min(Math.max(el.scrollHeight, 36), 140);
    el.style.height = `${nextHeight}px`;
  };

  const handleExecuteSlashCommand = (cmd: SlashCommand) => {
    setIsMenuManuallyOpen(false);
    if (cmd.actionType === "reset") {
      setMessages([]);
      setInputValue("");
      setEditingMessageId(null);
      if (textareaRef.current) textareaRef.current.style.height = "36px";
    } else if (cmd.actionType === "submit") {
      setInputValue("");
      if (textareaRef.current) textareaRef.current.style.height = "36px";
      handleSend(cmd.command);
    } else if (cmd.actionType === "prefill") {
      const nextVal = `${cmd.command} `;
      setInputValue(nextVal);
      setTimeout(() => {
        if (textareaRef.current) {
          textareaRef.current.focus();
          const len = nextVal.length;
          textareaRef.current.setSelectionRange(len, len);
        }
        adjustTextareaHeight();
      }, 50);
    }
  };

  const handleStartEdit = (msg: MessageItem) => {
    setEditingMessageId(msg.id);
    setInputValue(msg.content);
    setTimeout(() => {
      textareaRef.current?.focus();
      adjustTextareaHeight();
    }, 50);
  };

  const handleCancelQuery = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setLoading(false);
  };

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (isSlashOpen && filteredSlashCommands.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSlashSelectedIndex((prev) => (prev + 1) % filteredSlashCommands.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setSlashSelectedIndex((prev) => (prev - 1 + filteredSlashCommands.length) % filteredSlashCommands.length);
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        const selected = filteredSlashCommands[slashSelectedIndex];
        if (selected) {
          handleExecuteSlashCommand(selected);
        }
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setIsMenuManuallyOpen(false);
        if (inputValue === "/") {
          setInputValue("");
        }
        return;
      }
    }

    if (e.key === "Enter") {
      if (!e.shiftKey) {
        // Enter without shift -> submit query
        e.preventDefault();
        handleSend();
      } else {
        // Shift + Enter -> add newline & dynamically expand height
        setTimeout(adjustTextareaHeight, 0);
      }
    }
  };

  const handleSend = async (textToSend?: string) => {
    const text = (textToSend || inputValue).trim();
    if (!text || loading) return;

    if (text === "/new" || text === "/clear") {
      setMessages([]);
      setInputValue("");
      setEditingMessageId(null);
      setIsMenuManuallyOpen(false);
      if (textareaRef.current) textareaRef.current.style.height = "36px";
      return;
    }

    let baseHistoryMessages = messages;
    if (editingMessageId) {
      const editIdx = messages.findIndex((m) => m.id === editingMessageId);
      if (editIdx !== -1) {
        baseHistoryMessages = messages.slice(0, editIdx);
      }
      setEditingMessageId(null);
    }

    const userMsgId = `user-${baseHistoryMessages.length + 1}`;
    const newMessages: MessageItem[] = [
      ...baseHistoryMessages,
      { id: userMsgId, role: "user", content: text },
    ];
    setMessages(newMessages);
    setInputValue("");
    if (textareaRef.current) textareaRef.current.style.height = "36px";
    setLoading(true);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    // Extract recent 10 turns (up to 20 messages) for contextual memory
    const historyPayload = baseHistoryMessages
      .filter((m) => !m.id.startsWith("err-") && (m.role === "user" || m.role === "assistant"))
      .slice(-20)
      .map((m) => ({ role: m.role, content: m.content }));

    try {
      const res = await apiGatewayQuery(
        {
          question: text,
          domain: currentDomain,
          history: historyPayload,
        },
        controller.signal
      );

      setMessages([
        ...newMessages,
        {
          id: res.request_id,
          role: "assistant",
          content: res.answer,
          responsePayload: res,
        },
      ]);
    } catch (err: unknown) {
      if (controller.signal.aborted) {
        // User cancelled intentionally - suppress error
        return;
      }
      const msg = err instanceof Error ? err.message : "No response";
      setMessages([
        ...newMessages,
        {
          id: `err-${newMessages.length + 1}`,
          role: "assistant",
          content: `⚠️ Error connecting to AI Gateway: ${msg}`,
        },
      ]);
    } finally {
      abortControllerRef.current = null;
      setLoading(false);
    }
  };

  const starterPrompts = DOMAIN_PROMPTS[currentDomain] || DOMAIN_PROMPTS.workspace;
  const isConnected = Boolean(modelConfig?.is_connected);

  return (
    <>
      <aside
        aria-label="DE Platform Assistant"
        aria-hidden={!isOpen}
        className={`fixed top-topbar right-0 bottom-0 w-96 sm:w-assistant-drawer bg-surface border-l border-border shadow-xl z-drawer flex flex-col transition-all duration-300 ease-in-out ${
          isOpen ? "translate-x-0 opacity-100 pointer-events-auto" : "translate-x-full opacity-0 pointer-events-none"
        }`}
      >
        {/* Side Panel Header */}
        <div className="px-4 py-3 border-b border-border flex items-center justify-between bg-bg/60">
          <div className="flex items-center gap-2">
            <div className="flex size-7 items-center justify-center rounded-md bg-surface text-text-primary border border-border shadow-2xs">
              <Bot size={16} />
            </div>
            <div>
              <h3 className="text-xs font-semibold text-text-primary flex items-center gap-1.5">
                <span>DE Platform Assistant</span>
                {isConnected && (
                  <span className="rounded bg-surface px-1.5 py-0.5 text-3xs font-mono font-medium text-text-secondary border border-border">
                    {currentDomain.toUpperCase()}
                  </span>
                )}
              </h3>
              <p className="text-3xs text-text-muted flex items-center gap-1">
                <ShieldCheck size={11} className="text-success" />
                <span>Metadata-Only • Zero Raw Data Access</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 pr-9">
            {isConnected && (
              <>
                <button
                  type="button"
                  id="btn-new-chat-session"
                  onClick={() => {
                    setMessages([]);
                    setInputValue("");
                    setEditingMessageId(null);
                    if (textareaRef.current) textareaRef.current.style.height = "36px";
                  }}
                  className="size-7 rounded-md flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-surface-hover transition-colors cursor-pointer"
                  title="New chat session (/new)"
                  aria-label="New Session"
                >
                  <Plus size={15} />
                </button>
                <button
                  type="button"
                  onClick={() => setIsConfigDialogOpen(true)}
                  className="size-7 rounded-md flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-surface-hover transition-colors cursor-pointer"
                  title={`Configure Model & Keys (${modelConfig?.provider} / ${modelConfig?.model})`}
                  aria-label="Model Settings"
                >
                  <Settings size={14} />
                </button>
              </>
            )}
          </div>
        </div>

        {/* Checking config loading state */}
        {isCheckingConfig ? (
          <div className="flex-1 flex flex-col items-center justify-center space-y-2 text-text-secondary">
            <Loader2 size={20} className="animate-spin text-text-muted" />
            <p className="text-2xs">Checking model configuration...</p>
          </div>
        ) : !isConnected ? (
          /* =========================================================================
             Empty State: Connect to a model (Matches user's exact requested screen)
             ========================================================================= */
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
            <div className="relative mb-5 flex size-24 items-center justify-center rounded-full bg-bg border border-border/80 shadow-2xs">
              {/* Bot Monitor Line Art Illustration */}
              <svg
                width="48"
                height="48"
                viewBox="0 0 48 48"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                className="text-text-muted stroke-current"
              >
                {/* Monitor Outer Shell */}
                <rect x="6" y="10" width="36" height="26" rx="4" strokeWidth="1.8" />
                {/* Antenna */}
                <path d="M21 10V6H27V10" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                {/* Face screen inner */}
                <rect x="10" y="14" width="28" height="18" rx="2" strokeWidth="1.2" strokeDasharray="1 1" />
                {/* Eyes */}
                <circle cx="18" cy="22" r="1.6" fill="currentColor" />
                <circle cx="30" cy="22" r="1.6" fill="currentColor" />
                {/* Smile */}
                <path d="M20 27C21.5 28.5 26.5 28.5 28 27" strokeWidth="1.5" strokeLinecap="round" />
                {/* Base Stand */}
                <path d="M18 36L14 42H34L30 36" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>

            <p className="text-xs text-text-secondary max-w-xs leading-relaxed">
              To use DE Platform Assistant, please{" "}
              <button
                type="button"
                onClick={() => setIsConfigDialogOpen(true)}
                className="text-primary font-medium hover:underline cursor-pointer focus:outline-none"
              >
                connect to a model.
              </button>
            </p>
          </div>
        ) : (
          /* =========================================================================
             Active Assistant: Chat stream, route-aware suggestions, and input bar
             ========================================================================= */
          <>
            {/* Active Model Indicator & Hot Switcher Pill */}
            <div className="px-3.5 py-1.5 border-b border-border bg-bg/50 flex items-center justify-between text-3xs text-text-muted gap-2">
              <span className="flex items-center gap-1 shrink-0">
                <span>Context:</span>
                <strong className="text-text-primary font-medium capitalize">{currentDomain}</strong>
              </span>
              <div className="flex items-center gap-1 min-w-0">
                <span className="text-3xs text-text-muted font-mono shrink-0">groq/</span>
                <div className="relative flex items-center">
                  {isSwitchingModel && (
                    <Loader2 size={11} className="animate-spin text-primary mr-1 shrink-0" />
                  )}
                  <select
                    id="model-hot-switcher"
                    value={modelConfig?.model || "qwen/qwen3.8-27b"}
                    disabled={isSwitchingModel}
                    onChange={(e) => handleModelChange(e.target.value)}
                    className="rounded border border-border bg-surface px-1.5 py-0.5 text-3xs font-mono text-text-primary hover:border-text-secondary focus:border-primary focus:outline-none cursor-pointer transition-colors max-w-label-sm truncate"
                    title="Switch model immediately without re-entering API key"
                  >
                    <option value="qwen/qwen3.8-27b">qwen3.8-27b</option>
                    <option value="openai/gpt-oss-120b">gpt-oss-120b</option>
                    <option value="openai/gpt-oss-20b">gpt-oss-20b</option>
                    <option value="groq/compound">groq/compound</option>
                    <option value="llama-3.3-70b-versatile">llama-3.3-70b</option>
                    {modelConfig?.model &&
                      !["qwen/qwen3.8-27b", "openai/gpt-oss-120b", "openai/gpt-oss-20b", "groq/compound", "llama-3.3-70b-versatile"].includes(modelConfig.model) && (
                        <option value={modelConfig.model}>{modelConfig.model}</option>
                      )}
                  </select>
                </div>
              </div>
            </div>

            {modelSwitchError && (
              <div className="px-3.5 py-1 bg-danger-light/40 border-b border-danger/30 text-3xs text-danger flex items-center justify-between">
                <span>Error switching model: {modelSwitchError}</span>
                <button
                  type="button"
                  onClick={() => setModelSwitchError(null)}
                  className="hover:underline cursor-pointer font-bold ml-2"
                >
                  ✕
                </button>
              </div>
            )}

            {/* Message Stream */}
            <div
              ref={scrollContainerRef}
              onScroll={(e) => {
                lastScrollTopRef.current = e.currentTarget.scrollTop;
              }}
              className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs bg-bg/20"
            >
              {messages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center p-4 space-y-3">
                  <div className="size-10 rounded-xl bg-surface text-text-primary border border-border shadow-2xs flex items-center justify-center">
                    <Bot size={20} />
                  </div>
                  <div>
                    <h4 className="font-semibold text-text-primary text-xs mb-1">
                      Data Platform Assistant
                    </h4>
                    <p className="text-2xs text-text-secondary max-w-xs leading-relaxed">
                      Auto-detected context: <strong className="capitalize">{currentDomain}</strong>. Ready to answer questions, explain errors, and reason about platform metadata.
                    </p>
                  </div>

                  <div className="w-full space-y-1.5 pt-2">
                    <span className="text-3xs uppercase tracking-wider font-semibold text-text-muted block text-left">
                      Suggested queries ({currentDomain}):
                    </span>
                    {starterPrompts.map((prompt, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => handleSend(prompt)}
                        className="w-full text-left p-2 rounded-lg bg-surface border border-border hover:border-primary/40 hover:bg-surface-hover text-2xs text-text-secondary hover:text-text-primary transition-all cursor-pointer flex items-center justify-between group shadow-2xs"
                      >
                        <span className="truncate pr-2">{prompt}</span>
                        <ArrowRight size={12} className="opacity-0 group-hover:opacity-100 text-primary shrink-0 transition-opacity" />
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`group flex flex-col ${msg.role === "user" ? "items-end" : "items-start"}`}
                  >
                    <div className={`flex items-center gap-1.5 max-w-message ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
                      {msg.role === "user" && !loading && (
                        <button
                          type="button"
                          id={`btn-edit-msg-${msg.id}`}
                          onClick={() => handleStartEdit(msg)}
                          className="opacity-0 group-hover:opacity-100 p-1 text-text-muted hover:text-primary transition-opacity cursor-pointer rounded hover:bg-surface-hover shrink-0"
                          title="Edit message"
                          aria-label="Edit message"
                        >
                          <Pencil size={11} />
                        </button>
                      )}
                      <div
                        className={`rounded-lg p-2.5 text-xs leading-relaxed ${
                          msg.role === "user"
                            ? "bg-primary text-white font-medium shadow-2xs"
                            : "bg-surface border border-border text-text-primary shadow-2xs w-full"
                        }`}
                      >
                        {msg.role === "user" ? (
                          <p className="whitespace-pre-wrap">{msg.content}</p>
                        ) : (
                          <MarkdownContent content={msg.content} variant="chat" />
                        )}

                      {/* Evidence & data access payload */}
                      {msg.role === "assistant" && msg.responsePayload && (
                        <EvidencePanel
                          explanation={msg.responsePayload.explanation}
                          dataAccess={msg.responsePayload.data_access}
                          status={msg.responsePayload.status}
                          provider={msg.responsePayload.provider}
                        />
                      )}

                      {/* Interactive Action Cards */}
                      {msg.role === "assistant" && msg.responsePayload?.proposed_actions && msg.responsePayload.proposed_actions.length > 0 && (
                        <div className="mt-2.5 space-y-2">
                          {msg.responsePayload.proposed_actions.map((action, actIdx) => (
                            <PlatformActionCard
                              key={`action-card-${actIdx}`}
                              action={action}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ))
            )}

            {loading && (
              <div className="flex items-center gap-2 text-2xs text-text-secondary bg-surface p-2.5 rounded-lg border border-border w-fit shadow-2xs">
                <Loader2 size={13} className="animate-spin text-primary" />
                <span>Querying platform metadata via Context Broker...</span>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Input Bar */}
          <div className="p-3 border-t border-border bg-surface relative">
            {/* Slash Command Autocomplete Popover */}
            {isSlashOpen && filteredSlashCommands.length > 0 && (
              <div
                id="slash-command-menu"
                className="absolute bottom-full left-3 right-3 mb-2 rounded-lg border border-border bg-surface shadow-lg overflow-hidden z-20"
              >
                <div className="px-2.5 py-1.5 bg-bg/80 border-b border-border/60 flex items-center justify-between text-3xs text-text-muted font-medium">
                  <span className="flex items-center gap-1">
                    <Terminal size={11} className="text-primary" />
                    <span>Supported Commands ({currentDomain})</span>
                  </span>
                  <div className="flex items-center gap-2">
                    <span>↑↓ navigate • ↵ select • esc dismiss</span>
                    <button
                      type="button"
                      onClick={() => setIsMenuManuallyOpen(false)}
                      className="hover:text-text-primary p-0.5 rounded cursor-pointer"
                      title="Close menu"
                    >
                      <X size={10} />
                    </button>
                  </div>
                </div>
                <div className="p-1 space-y-0.5 max-h-48 overflow-y-auto">
                  {filteredSlashCommands.map((cmd, idx) => {
                    const isSelected = idx === slashSelectedIndex;
                    return (
                      <button
                        key={cmd.id}
                        type="button"
                        id={`slash-cmd-${cmd.id}`}
                        onClick={() => handleExecuteSlashCommand(cmd)}
                        className={`w-full flex items-center justify-start px-2.5 py-1.5 rounded-md text-left transition-colors cursor-pointer text-xs ${
                          isSelected
                            ? "bg-primary text-white"
                            : "hover:bg-surface-hover text-text-primary"
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono font-semibold text-2xs px-1.5 py-0.5 rounded bg-surface/40 border border-current/20 shrink-0">
                            {cmd.command}
                          </span>
                          <span className="text-2xs truncate">
                            {cmd.description}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Editing banner if editing an existing user message */}
            {editingMessageId && (
              <div className="mb-2 flex items-center justify-between rounded-md bg-primary/10 border border-primary/20 px-2.5 py-1 text-3xs text-primary font-medium">
                <span className="flex items-center gap-1.5">
                  <Pencil size={11} />
                  <span>Editing previous message</span>
                </span>
                <button
                  type="button"
                  id="btn-cancel-edit-msg"
                  onClick={() => {
                    setEditingMessageId(null);
                    setInputValue("");
                    if (textareaRef.current) textareaRef.current.style.height = "36px";
                  }}
                  className="text-text-muted hover:text-text-primary hover:underline cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSend();
              }}
              className="flex items-end gap-2"
            >
              {/* Command helper toggle button */}
              <button
                type="button"
                id="btn-toggle-slash-commands"
                onClick={() => setIsMenuManuallyOpen((prev) => !prev)}
                title="Browse supported commands (/)"
                aria-label="Browse supported commands"
                className={`flex size-9 items-center justify-center rounded-lg border transition-colors cursor-pointer shrink-0 ${
                  isSlashOpen
                    ? "bg-primary/10 border-primary text-primary"
                    : "border-border bg-bg text-text-muted hover:text-text-primary hover:border-text-muted"
                }`}
              >
                <Terminal size={14} className="text-primary" />
              </button>

              <textarea
                ref={textareaRef}
                rows={1}
                value={inputValue}
                onChange={(e) => {
                  setInputValue(e.target.value);
                  adjustTextareaHeight();
                }}
                onKeyDown={handleTextareaKeyDown}
                placeholder="Ask anything or type '/' for commands..."
                title="Ask anything or type '/' for commands (Shift+Enter for new line)"
                disabled={loading}
                className="flex-1 resize-none overflow-y-auto rounded-lg border border-border bg-bg px-3 py-2 text-xs text-text-primary placeholder:text-text-disabled placeholder:truncate focus:outline-hidden focus:border-primary transition-all disabled:opacity-50 min-h-composer max-h-composer-max leading-relaxed"
              />

              {loading ? (
                <button
                  type="button"
                  id="btn-cancel-query"
                  onClick={handleCancelQuery}
                  className="flex size-9 items-center justify-center rounded-lg bg-accent-red text-white hover:bg-accent-red/90 transition-colors cursor-pointer shadow-2xs shrink-0"
                  title="Stop generating response"
                  aria-label="Stop query"
                >
                  <Square size={12} fill="currentColor" />
                </button>
              ) : (
                <button
                  type="submit"
                  id="btn-send-query"
                  disabled={!inputValue.trim()}
                  className="flex size-9 items-center justify-center rounded-lg bg-primary text-white hover:bg-primary/90 transition-colors disabled:opacity-40 cursor-pointer shadow-2xs shrink-0"
                  aria-label="Send query"
                >
                  <Send size={14} />
                </button>
              )}
            </form>
          </div>
          </>
        )}
      </aside>

      {/* Model Configuration Modal */}
      <ModelConfigDialog
        isOpen={isConfigDialogOpen}
        onClose={() => setIsConfigDialogOpen(false)}
        onSuccess={(cfg) => {
          setModelConfig(cfg);
        }}
        currentConfig={modelConfig}
      />
    </>
  );
}
