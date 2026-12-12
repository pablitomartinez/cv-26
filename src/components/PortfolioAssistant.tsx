import {
  FormEvent,
  ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Bot, Send, X } from "lucide-react";
import MatrixRevealText from "@/components/MatrixRevealText";
import TechBurstCanvas, {
  type TechBurstHandle,
} from "@/components/TechBurstCanvas";
import {
  AssistantRequestError,
  getVisibleAssistantContent,
  genericAssistantError,
  requestAssistantMessage,
} from "@/lib/assistantApi";

type MessageRole = "user" | "assistant";
type AssistantApiError = "rate_limit" | "generic";

interface ChatMessage {
  id: number;
  role: MessageRole;
  content: string;
  animate?: boolean;
  retryContent?: string;
}

const initialMessage: ChatMessage = {
  id: 1,
  role: "assistant",
  content:
    "Hola 👋 Soy el asistente de Pablo. Puedo contarte sobre su experiencia, proyectos, tecnologías y formación.",
  animate: true,
};

const suggestedQuestions = [
  "¿Quién es Pablo?",
  "¿Qué proyectos desarrolló?",
  "¿Con qué tecnologías trabaja?",
  "¿Qué experiencia tiene?",
];

const MAX_HISTORY_ITEMS = 8;
const isSafeLink = (url: string): boolean => {
  try {
    const parsedUrl = new URL(url);
    return ["http:", "https:", "mailto:"].includes(parsedUrl.protocol);
  } catch {
    return false;
  }
};

const renderLink = (href: string, label: string, key: string): ReactNode => (
  <a
    key={key}
    href={href}
    target="_blank"
    rel="noreferrer noopener"
    className="font-semibold underline decoration-current/40 underline-offset-2 break-all hover:decoration-current"
  >
    {label}
  </a>
);

const renderInlineContent = (text: string, keyPrefix: string): ReactNode[] => {
  const nodes: ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|\[[^\]]+\]\(https?:\/\/[^)\s]+\)|https?:\/\/[^\s)]+)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text)) !== null) {
    const token = match[0];

    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const key = `${keyPrefix}-${match.index}`;
    const markdownLink = token.match(/^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/);

    if (markdownLink && isSafeLink(markdownLink[2])) {
      nodes.push(renderLink(markdownLink[2], markdownLink[1], key));
    } else if (token.startsWith("http") && isSafeLink(token)) {
      nodes.push(renderLink(token, token, key));
    } else if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(<strong key={key}>{token.slice(2, -2)}</strong>);
    } else {
      nodes.push(token);
    }

    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
};

const RichMessageContent = ({ content }: { content: string }) => {
  const lines = content.split(/\r?\n/);
  const rendered: ReactNode[] = [];
  let listItems: string[] = [];

  const flushList = (key: string) => {
    if (listItems.length === 0) return;

    rendered.push(
      <ul key={key} className="my-2 list-disc space-y-1 pl-4">
        {listItems.map((item, index) => (
          <li key={`${key}-${index}`}>
            {renderInlineContent(item, `${key}-${index}`)}
          </li>
        ))}
      </ul>,
    );
    listItems = [];
  };

  lines.forEach((line, index) => {
    const listMatch = line.match(/^\s*(?:[-*]|\d+\.)\s+(.+)$/);

    if (listMatch) {
      listItems.push(listMatch[1]);
      return;
    }

    flushList(`list-${index}`);

    rendered.push(
      <p key={`p-${index}`} className={line ? "my-2 first:mt-0 last:mb-0" : "my-3"}>
        {line ? renderInlineContent(line, `p-${index}`) : "\u00A0"}
      </p>,
    );
  });

  flushList("list-final");

  return <>{rendered}</>;
};

const CLOSE_ANIMATION_MS = 200;

const PortfolioAssistant = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([initialMessage]);
  const [isSending, setIsSending] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const techBurstRef = useRef<TechBurstHandle>(null);
  const wasOpenRef = useRef(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const nextMessageId = useRef(2);
  const requestInFlightRef = useRef(false);
  const closeTimerRef = useRef<number | null>(null);

  const openAssistant = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }

    setIsClosing(false);
    // Only a fresh chat replays the greeting; existing history stays static.
    setMessages((currentMessages) =>
      currentMessages.length === 1
        ? [{ ...currentMessages[0], animate: true }]
        : currentMessages,
    );
    setIsOpen(true);
  }, []);

  const closeAssistant = useCallback(() => {
    if (!isOpen || isClosing) return;

    // A panel closed mid-animation should not replay its history on reopen.
    setMessages((currentMessages) =>
      currentMessages.some((message) => message.animate)
        ? currentMessages.map((message) =>
            message.animate ? { ...message, animate: false } : message,
          )
        : currentMessages,
    );

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setIsClosing(false);
      setIsOpen(false);
      return;
    }

    // Keep the panel mounted while its exit animation plays, then unmount it.
    setIsClosing(true);
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setIsClosing(false);
      setIsOpen(false);
    }, CLOSE_ANIMATION_MS);
  }, [isClosing, isOpen]);

  useEffect(
    () => () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    },
    [],
  );

  useEffect(() => {
    if (!isOpen) {
      // Restore focus after React mounts the trigger again, but not on initial load.
      if (wasOpenRef.current) {
        triggerRef.current?.focus();

        // A small pulse on the trigger suggests the chat folded back into it.
        const rect = triggerRef.current?.getBoundingClientRect();
        if (rect) {
          techBurstRef.current?.burst(
            rect.left + rect.width / 2,
            rect.top + rect.height / 2,
            0.85,
          );
        }
      }
      wasOpenRef.current = false;
      return;
    }

    wasOpenRef.current = true;
    inputRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeAssistant();
      }
    };

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && panelRef.current?.contains(target)) return;
      closeAssistant();
    };

    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("pointerdown", handlePointerDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [closeAssistant, isOpen]);

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent("portfolio-assistant-open-change", {
        detail: { isOpen },
      }),
    );
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    // Let the panel mount and settle before aiming the burst at its header.
    const frame = window.requestAnimationFrame(() => {
      const rect = panelRef.current?.getBoundingClientRect();
      techBurstRef.current?.burst(
        rect ? rect.left + 32 : window.innerWidth - 48,
        rect ? rect.top + 26 : window.innerHeight - 48,
        1.05,
      );
    });

    return () => window.cancelAnimationFrame(frame);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;

    messagesEndRef.current?.scrollIntoView({
      behavior: reducedMotion ? "auto" : "smooth",
      block: "nearest",
    });
  }, [isOpen, isSending, messages]);

  const handleRevealComplete = useCallback((messageId: number) => {
    setMessages((currentMessages) =>
      currentMessages.map((message) =>
        message.id === messageId && message.animate
          ? { ...message, animate: false }
          : message,
      ),
    );
  }, []);

  const buildHistoryPayload = (currentMessages: ChatMessage[]) =>
    currentMessages.slice(-MAX_HISTORY_ITEMS).map(({ role, content }) => ({
      role,
      content,
    }));

  const buildRateLimitMessage = (retryAfterHeader: string | null): string => {
    const retryAfter = retryAfterHeader
      ? Number.parseInt(retryAfterHeader, 10)
      : Number.NaN;

    if (Number.isInteger(retryAfter) && retryAfter > 0) {
      const minutes = Math.max(1, Math.ceil(retryAfter / 60));
      return `Alcanzaste el límite de mensajes. Probá nuevamente en aproximadamente ${minutes} min.`;
    }

    return "Alcanzaste el límite de mensajes. Probá nuevamente más tarde.";
  };

  const sendMessage = async (content: string) => {
    const trimmedContent = content.trim();
    if (!trimmedContent || requestInFlightRef.current) return;

    requestInFlightRef.current = true;
    setIsSending(true);

    const userMessage: ChatMessage = {
      id: nextMessageId.current++,
      role: "user",
      content: trimmedContent,
    };

    const history = buildHistoryPayload(messages);

    setMessages((currentMessages) => [...currentMessages, userMessage]);
    setInput("");

    try {
      const fullContent = await requestAssistantMessage(trimmedContent, history);

      // Capture the ID before React executes any queued state updater.
      const assistantMessageId = nextMessageId.current++;
      setMessages((currentMessages) => [
        ...currentMessages,
        {
          id: assistantMessageId,
          role: "assistant",
          content: fullContent,
          animate: true,
        },
      ]);
    } catch (error) {
      const errorKind: AssistantApiError =
        error instanceof AssistantRequestError ? error.kind : "generic";
      const retryAfter = error instanceof AssistantRequestError
        ? error.retryAfter
        : null;

      const errorMessageId = nextMessageId.current++;
      setMessages((currentMessages) => [
        ...currentMessages,
        {
          id: errorMessageId,
          role: "assistant",
          content:
            errorKind === "rate_limit"
              ? buildRateLimitMessage(retryAfter)
              : genericAssistantError,
          animate: false,
          retryContent: trimmedContent,
        },
      ]);
    } finally {
      requestInFlightRef.current = false;
      setIsSending(false);
      inputRef.current?.focus();
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    sendMessage(input);
  };

  return (
    <>
      {(isOpen || isClosing) && (
        <section
          ref={panelRef}
          id="portfolio-assistant-panel"
          role="dialog"
          aria-labelledby="portfolio-assistant-title"
          aria-describedby="portfolio-assistant-description"
          // One layer above Header (100), so it cannot intercept the close button.
          className={`fixed inset-x-3 bottom-3 z-[101] flex h-[min(78dvh,680px)] origin-bottom flex-col overflow-hidden rounded-2xl border border-primary/20 bg-card text-card-foreground shadow-2xl duration-200 ease-out sm:inset-x-auto sm:bottom-24 sm:right-5 sm:h-[min(640px,calc(100dvh-8rem))] sm:w-[min(410px,calc(100vw-2.5rem))] sm:origin-bottom-right md:right-8 motion-reduce:animate-none ${
            isClosing
              ? "pointer-events-none animate-out fade-out-0 slide-out-to-bottom-3 zoom-out-95"
              : "animate-in fade-in-0 slide-in-from-bottom-3 zoom-in-95"
          }`}
        >
          <header className="flex items-center gap-3 border-b border-border bg-background/70 px-4 py-3.5 backdrop-blur-sm sm:py-4">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground sm:h-10 sm:w-10">
              <Bot size={20} strokeWidth={1.8} aria-hidden="true" />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <h2
                  id="portfolio-assistant-title"
                  className="whitespace-nowrap text-base font-display leading-tight text-foreground"
                >
                  Asistente de Pablo
                </h2>
                <span className="shrink-0 whitespace-nowrap rounded-full border border-primary/20 bg-primary/10 px-2 py-0.5 text-[9px] font-bold uppercase tracking-widest text-primary">
                  IA activa
                </span>
              </div>
              <p
                id="portfolio-assistant-description"
                className="mt-1 text-xs leading-relaxed text-muted-foreground"
              >
                Un asistente sobre su perfil, no Pablo hablando directamente.
              </p>
            </div>

            <button
              type="button"
              onClick={closeAssistant}
              aria-label="Cerrar asistente de Pablo"
              className="-mr-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-card motion-reduce:transition-none sm:h-11 sm:w-11"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </header>

          <div
            className="flex-1 space-y-4 overflow-y-auto bg-background/35 px-4 py-5"
            role="log"
            aria-live="polite"
            aria-relevant="additions"
          >
            {messages.map((message) => (
              <div
                key={message.id}
                className={`flex ${
                  message.role === "user" ? "justify-end" : "justify-start"
                }`}
              >
                <div
                  className={`max-w-[88%] overflow-hidden rounded-2xl px-4 py-3 text-sm leading-relaxed [overflow-wrap:anywhere] ${{
                    user: "rounded-br-md bg-primary text-primary-foreground whitespace-pre-wrap",
                    assistant:
                      "rounded-bl-md border border-border bg-card text-card-foreground shadow-sm",
                  }[message.role]}`}
                >
                  {message.role === "assistant" ? (
                    <>
                      <MatrixRevealText
                        text={
                          getVisibleAssistantContent(message) ||
                          genericAssistantError
                        }
                        animate={message.animate === true}
                        onComplete={() => handleRevealComplete(message.id)}
                        renderText={(visibleText) => (
                          <RichMessageContent content={visibleText} />
                        )}
                      />
                      {message.retryContent && (
                        <button
                          type="button"
                          onClick={() => sendMessage(message.retryContent!)}
                          disabled={isSending}
                          className="mt-2 text-xs font-semibold text-primary underline underline-offset-2 disabled:opacity-50"
                        >
                          Reintentar
                        </button>
                      )}
                    </>
                  ) : (
                    message.content
                  )}
                </div>
              </div>
            ))}

            {isSending && (
              <div className="flex justify-start" role="status">
                <div className="rounded-2xl rounded-bl-md border border-border bg-card px-4 py-3 text-sm text-muted-foreground shadow-sm">
                  <span className="animate-pulse motion-reduce:animate-none">
                    Conectando con el asistente…
                  </span>
                </div>
              </div>
            )}

            {messages.length === 1 && (
              <div className="space-y-2 pt-1" aria-label="Preguntas sugeridas">
                <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
                  Podés empezar por acá
                </p>
                <div className="flex flex-wrap gap-2">
                  {suggestedQuestions.map((question) => (
                    <button
                      key={question}
                      type="button"
                      onClick={() => sendMessage(question)}
                      disabled={isSending}
                      className="rounded-full border border-primary/25 bg-card px-3 py-2 text-left text-xs font-medium text-foreground transition-colors hover:border-primary/50 hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background motion-reduce:transition-none"
                    >
                      {question}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          <form
            onSubmit={handleSubmit}
            className="border-t border-border bg-card p-3"
          >
            <div className="flex items-center gap-2 rounded-xl border border-input bg-background p-1.5 focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-primary/20">
              <label htmlFor="portfolio-assistant-input" className="sr-only">
                Escribí una pregunta sobre Pablo
              </label>
              <input
                ref={inputRef}
                id="portfolio-assistant-input"
                type="text"
                value={input}
                onChange={(event) => setInput(event.target.value)}
                placeholder="Preguntá sobre Pablo..."
                autoComplete="off"
                maxLength={500}
                disabled={isSending}
                className="min-w-0 flex-1 bg-transparent px-3 py-2 text-sm text-foreground outline-none"
              />
              <button
                type="submit"
                disabled={!input.trim() || isSending}
                aria-label="Enviar mensaje"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none"
              >
                <Send size={17} aria-hidden="true" />
              </button>
            </div>
          </form>
        </section>
      )}

      <TechBurstCanvas ref={techBurstRef} />

      {!isOpen && !isClosing && (
        <button
          ref={triggerRef}
          type="button"
          onClick={openAssistant}
          aria-label="Abrir asistente de Pablo"
          aria-controls="portfolio-assistant-panel"
          aria-expanded={isOpen}
          className="group fixed bottom-5 right-5 z-50 flex h-12 items-center gap-2 rounded-full border border-primary/25 bg-primary px-3.5 text-primary-foreground shadow-lg transition-all hover:-translate-y-0.5 hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background motion-reduce:transform-none motion-reduce:transition-none md:bottom-8 md:right-8"
        >
          <Bot size={19} strokeWidth={1.8} aria-hidden="true" />
          <span className="hidden pr-1 text-xs font-bold uppercase tracking-[0.12em] sm:inline">
            Asistente
          </span>
        </button>
      )}
    </>
  );
};

export default PortfolioAssistant;
