# AGENTS.md — Costituzione di ingegneria e design di AETHER OS

> **Italiano / Italian.** Questo è l'originale di lavoro. La versione inglese, che
> è quella letta da strumenti e contributori, è in [`../AGENTS.md`](../AGENTS.md);
> se le due divergono, vale questo documento. L'italiano resta la lingua di lavoro
> del progetto: gli strumenti agentici leggono l'inglese, ma le decisioni si
> discutono qui.

Questo file definisce l'architettura, i vincoli di leggerezza, gli standard estetici e il flusso di lavoro obbligatorio per sviluppare **AETHER OS** in questo repository.

---

## 1. Visione e Paradigma Fondamentale
Stiamo costruendo **AETHER OS**: un sistema operativo concettuale/interattivo radicalmente diverso dai desktop classici a finestre disordinate.
- **Zero-Clutter Spatial Workspace**: niente icone sparse, niente barre sovraffollate, niente finestre sovrapposte incontrollate. Lo spazio operativo si adatta all'intento corrente dell'utente.
- **Command-First Interaction**: ogni azione (aprire moduli, navigare file, cambiare stato, lanciare comandi) deve essere raggiungibile sia tramite UI diretta sia istantaneamente da tastiera tramite la **Command & Intent Bar**.
- **Modulare ed Estensibile**: le funzionalità vivono come moduli/app registrabili nel kernel senza dover modificare il core dell'OS.

---

## 2. Regole Ferree di Leggerezza e Performance (Non Negoziabili)
1. **Zero-Bloat Policy**:
   - NON installare librerie esterne pesanti o ridondanti se la piattaforma nativa o poche righe di codice pulito risolvono il problema.
   - Prima di aggiungere qualsiasi dipendenza, verifica che sia strettamente necessaria e leggera.
2. **Stato Granulare e Reattività Chirurgica**:
   - Nessun re-render globale dell'intero OS per aggiornamenti locali (es. tick di un orologio, input in un editor, log di un processo).
   - Separa rigorosamente lo stato del **Kernel** (processi, filesystem virtuale, event bus) dallo stato locale delle **App**.
3. **Rendering & Animazioni 60/120fps**:
   - Anima solo proprietà compositor-friendly (`transform`, `opacity`). Evita animazioni su `width`, `height`, `top`, `left` o ombre pesanti ridisegnate ad ogni frame.
   - Rispetta sempre `prefers-reduced-motion`.
   - Evita effetti visivi costosi (es. `backdrop-filter: blur(...)` annidati o su decine di elementi simultanei) che degradano le prestazioni.
4. **Caricamento Modulare**:
   - Carica moduli e app in modo lazy/dinamico quando possibile, mantenendo il boot dell'OS istantaneo.

---

## 3. Standard Grafico ed Estetico ("Precision-Crafted UI")
- **Stile Visivo**: editorial-futuristic / Swiss precision. Superfici calibrate, contrasto netto, gerarchia tipografica rigorosa, bordi sottili (`1px`), spaziature coerenti basate su scala regolare (es. multipli di 4px).
- **No "Fake Sci-Fi"**: evita neon confusi, bagliori illeggibili, animazioni decorative inutili o rumore visivo. Ogni elemento grafico deve avere una funzione chiara.
- **Feedback Tattile e Stati Chiari**: ogni interazione deve avere un feedback immediato (hover, active, focus-visible, loading, error) e piena navigabilità da tastiera.
- **Design Token Centralizzati**: colori, spaziature, raggi, tipografia e tempi di transizione devono essere definiti in un unico sistema di token (niente valori hardcodati sparsi nei componenti).

---

## 4. Architettura Obbligatoria del Repository
Mantieni questa separazione netta dei livelli:

```text
src/
├── kernel/        # Core OS: Process Manager, Virtual Filesystem, Event Bus, Shortcuts, Persistence
├── shell/         # UI Shell: Workspace Stage, Command Bar, Dock/Switcher minimale, Notification/Toast
├── design/        # Design System: Token CSS/JS, primitivi UI accessibili, icone vettoriali leggere
├── apps/          # App native indipendenti (ognuna con manifest, stato isolato e entry point)
└── shared/        # Tipi, utility pure e costanti condivise
```

---

## 7. Funzionalità Distintive Core (Priorità Alta)
- **Live Module Piping**: i moduli espongono input/output reattivi collegabili tramite l'Event Bus.
- **Workspace Time-Travel**: il Kernel supporta snapshot diff-based dello stato/VFS per tornare indietro o avanti nel tempo.
- **Adaptive Intent Modes**: la Shell supporta modalità operative (`DEEP WORK`, `COMMAND / LAB`, `CANVAS`) con transizioni fluide.
- **Contextual Action Halo**: selezioni di testo, numeri o file attivano azioni contestuali rapide senza attrito.
- **Linked Sessions**: più finestre condividono un solo workspace (VFS + impostazioni) via `BroadcastChannel`, senza server. È l'unico canale ammesso tra processi Pi diversi: desktop (moduli aperti, focus) resta per-finestra, e va tenuto tale.

---

## 8. Filosofia Open, Compatibilità Universale & Estensibilità
- **100% Libero e Modificabile**: il progetto nasce per essere aperto, leggibile e facilmente estendibile dalla community o da chiunque voglia personalizzarlo (licenza **AGPL-3.0-or-later**: aperta e reciproca — chi costruisce sopra non può chiudere — e guida chiara per creare nuovi moduli/plugin).
- **Gira su Qualsiasi Macchina**: ottimizza per bassa memoria, avvio rapido e prestazioni costanti anche su PC datati o schermi non ad altissimo refresh rate. Se mancano funzionalità avanzate del browser/ambiente, usa fallback puliti senza mai rompere l'esperienza.
- **SDK / Plugin Facile**: aggiungere un nuovo modulo, comando, tema o app deve richiedere il minimo codice boilerplate possibile, con interfacce ben documentate e punti di estensione chiari.

---

## 9. Evidenza: prima guarda, poi parla

Le regole qui sopra sono costate errori veri. Il 7 dicembre 2026 un telefono ha
trovato quattro difetti che la scrivania non vedeva, e la scrivania ne ha inventati
tre che il telefono non aveva. Quindi: **misura, poi parla**.

- **Il surrogato non è la cosa.** Una viewport da 390 px in un browser desktop non è
  un telefono. Se c'è un emulatore o un dispositivo, si verifica lì.
- **Un verde che nessuno ha visto diventare rosso non è un verde.** Togli la
  correzione, guardala fallire, rimettila.
- **Un controllo che non trova niente può non stare controllando niente.** Se il
  soggetto manca, il test deve fallire, non restituire una lista vuota.
- **I numeri in prosa invecchiano**: si misurano (`npm run readme:counts`) o non si
  scrivono.
- **Le ipotesi si scrivono come ipotesi**, accanto a cosa le confermerebbe e a cosa
  non è stato letto.
- **Uno screenshot è prova solo se è lo schermo.**
- **Un link è una promessa**: i link relativi dei documenti si risolvono sul
  filesystem (`tests/docs-links.test.ts`).
