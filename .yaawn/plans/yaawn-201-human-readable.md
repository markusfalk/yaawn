#### What changes

Today the overnight run keeps the computer awake with `caffeinate` (macOS) or `systemd-inhibit` (Linux). Inside WSL2 — the Linux system that runs inside Windows — `systemd-inhibit` only keeps that Linux system awake, so Windows still goes to sleep. The change teaches the overnight run to notice it is inside WSL2 and, there, ask Windows itself to stay awake. Native Windows outside WSL2 gets documentation only, no new code.

#### How the run picks its keep-awake tool

A new shared helper, `isWsl`, reads the system's release name. That name contains `microsoft` inside WSL2, so no file has to be read. The keep-awake code uses this answer to choose which tools to look for. macOS and Linux keep exactly today's order.

```mermaid
flowchart TD
    A[Overnight run starts] --> B{Inside WSL2?}
    B -- No --> C{caffeinate or systemd-inhibit found?}
    C -- Yes --> D[Keep awake as today]
    C -- No --> E[Refuse with today's message]
    B -- Yes --> F{pwsh.exe or powershell.exe found?}
    F -- Yes --> G[Start Windows wake holder]
    F -- No --> H[Refuse with WSL2 message naming both tools]
```

#### How the Windows wake holder works

The holder is a small PowerShell program. PowerShell is the Windows command shell, and WSL2 can start it directly. The holder tells Windows "the system is needed" through the Windows function `SetThreadExecutionState`, then waits for its input to close. When yaawn's process ends — normally, on Ctrl+C, or even when it is killed — that input closes, the holder exits, and Windows drops the request by itself. Windows power settings never change. The script is fixed text sent encoded, so no user input reaches it and nothing has to be quoted.

```mermaid
sequenceDiagram
    participant Y as yaawn overnight run
    participant H as PowerShell holder
    participant W as Windows
    Y->>H: start holder, keep its input open
    H->>W: SetThreadExecutionState (system needed)
    Note over H: waits for its input to close
    Y-->>H: run ends, input closes
    H->>W: holder exits, request is dropped
```

#### Messages and banner

The preflight check — the checks before a run starts — now asks one function, `keepAwakeToolFailure`, for its refusal text. That function returns the WSL2 message inside WSL2 and today's message elsewhere. The walk-away banner says `Plug it in - keep the lid open.` inside WSL2, because closing the lid still puts Windows to sleep. macOS and Linux keep `you can close the lid`.

#### Docs

The website gets a new `Windows (WSL2)` setup guide in its prerequisites section: Windows 11, WSL2, cloning into the WSL home folder, keeping WSL running, leaving interop on, and installing every tool inside WSL2. The package README says Windows means WSL2 and links to that guide. The `/yaawn-implement` skill and the glossary name the new holder next to `caffeinate` and `systemd-inhibit`.

#### Verification

Unit tests cover the WSL check, the tool order on both platforms, the encoded script, the holder's clean-up, both refusal messages, and both banners. The test suites pin the platform to "not WSL2", so running them inside WSL2 never starts a real `pwsh.exe`. There is no Windows CI: after release, a Windows teammate does one real overnight run in WSL2.
