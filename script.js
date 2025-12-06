const BACKEND_URL = "http://localhost:9010";

// Global State
let filePanel = null;
let settingsPanel = null;
let conversationListPanel = null;
let searchTimeout = null;
let activeWindows = []; // Track all active ChatWindow instances

// =========================================
//  CHAT WINDOW CLASS
// =========================================

class ChatWindow {
    constructor(conversationId = null, initialHistory = []) {
        this.id = conversationId || crypto.randomUUID();
        this.history = initialHistory; // Array of {role, content}
        this.panel = null;
        this.messagesContainer = null;
        this.isNew = !conversationId;
        this.title = conversationId ? "Loading..." : "New Chat";

        this.createUI();
        activeWindows.push(this);

        if (conversationId) {
            this.loadConversation(conversationId);
        } else {
            this.appendMessage("assistant", "I’m AION, your AI document helper. Upload a file or ask a question.");
        }
    }

    createUI() {
        this.panel = document.createElement("div");
        this.panel.className = "rag-panel";
        this.panel.style.zIndex = getNextZIndex();

        // Random offset for new windows so they don't stack perfectly
        const offset = activeWindows.length * 20 + 50;
        this.panel.style.top = `${offset}px`;
        this.panel.style.left = `${offset}px`;

        const header = document.createElement("div");
        header.className = "rag-header";

        const titleDiv = document.createElement("div");
        titleDiv.className = "rag-title";
        titleDiv.textContent = this.title;
        this.titleElement = titleDiv;

        const actions = document.createElement("div");
        actions.className = "rag-header-actions";

        // Settings Button
        const settingsBtn = document.createElement("button");
        settingsBtn.className = "rag-btn-icon"; settingsBtn.innerHTML = "⚙️"; settingsBtn.title = "Settings";
        settingsBtn.onclick = (e) => { e.stopPropagation(); createSettingsPanel(); };

        // Download Button (History)
        const dlBtn = document.createElement("button");
        dlBtn.className = "rag-btn-icon"; dlBtn.innerHTML = "💾"; dlBtn.title = "Download History";
        dlBtn.onclick = (e) => { e.stopPropagation(); this.downloadHistory(); };

        // Help Button
        const helpBtn = document.createElement("button");
        helpBtn.className = "rag-btn-icon"; helpBtn.innerHTML = "❓"; helpBtn.title = "User Manual";
        helpBtn.onclick = (e) => { e.stopPropagation(); createHelpViewer(); };

        // New Chat Button
        const newChatBtn = document.createElement("button");
        newChatBtn.className = "rag-btn-icon";
        newChatBtn.innerHTML = "➕";
        newChatBtn.title = "New Chat";
        newChatBtn.onclick = (e) => {
            e.stopPropagation();
            this.saveConversation().then(() => new ChatWindow());
        };

        const minBtn = document.createElement("button");
        minBtn.className = "rag-btn-icon"; minBtn.innerHTML = "−";
        minBtn.onclick = (e) => {
            e.stopPropagation();
            this.panel.classList.toggle("rag-collapsed");
            minBtn.innerHTML = this.panel.classList.contains("rag-collapsed") ? "□" : "−";
        };

        const closeBtn = document.createElement("button");
        closeBtn.className = "rag-btn-icon"; closeBtn.innerHTML = "×";
        closeBtn.onclick = (e) => {
            e.stopPropagation();
            this.close();
        };

        actions.append(settingsBtn, dlBtn, helpBtn, newChatBtn, minBtn, closeBtn);
        header.append(titleDiv, actions);

        this.messagesContainer = document.createElement("div");
        this.messagesContainer.className = "rag-messages";

        // Controls (Strict Mode, CoT)
        const controls = document.createElement("div");
        controls.className = "rag-controls";

        const switchWrap = document.createElement("div");
        switchWrap.style.display = "flex"; switchWrap.style.gap = "6px"; switchWrap.style.alignItems = "center";
        this.strictCheck = document.createElement("input"); this.strictCheck.type = "checkbox";
        switchWrap.append(this.strictCheck, "Strict Mode");

        const cotWrap = document.createElement("div");
        cotWrap.style.display = "flex"; cotWrap.style.gap = "6px"; cotWrap.style.alignItems = "center";
        this.cotCheck = document.createElement("input"); this.cotCheck.type = "checkbox"; this.cotCheck.checked = true;
        cotWrap.append(this.cotCheck, "CoT");

        controls.append(switchWrap, cotWrap);

        const footer = document.createElement("div");
        footer.className = "rag-footer";

        const input = document.createElement("textarea");
        input.className = "rag-input"; input.rows = 1; input.placeholder = "Ask AION...";
        input.oninput = function () { this.style.height = "auto"; this.style.height = Math.min(this.scrollHeight, 100) + "px"; };

        const sendBtn = document.createElement("button");
        sendBtn.className = "rag-send"; sendBtn.innerHTML = "➜";

        const sendAction = () => this.sendMessage(input, sendBtn);
        sendBtn.onclick = sendAction;
        input.onkeydown = e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendAction(); } };

        footer.append(input, sendBtn);

        const resizer = document.createElement("div");
        resizer.className = "rag-resizer";

        this.panel.append(header, this.messagesContainer, controls, footer, resizer);
        document.body.appendChild(this.panel);

        // Bring to front on click
        this.panel.onmousedown = () => bringToFront(this.panel);

        enableDrag(this.panel, header);
        enableResize(this.panel, resizer);
    }

    async loadConversation(id) {
        // SIMULATION: Load dummy conversation data
        const dummyData = {
            "c1": { title: "how many documents are categor...", messages: [{ role: "user", content: "How many documents do I have indexed?" }, { role: "assistant", content: "You currently have 4 documents indexed in the knowledge base." }] },
            "c2": { title: "do you have a document about d...", messages: [{ role: "user", content: "do you have a document about data partitioning?" }, { role: "assistant", content: "Yes, the Core Architectural Principles document mentions **Axiom 2: Strict Data Partitioning** to ensure user profile data is segregated." }] },
        };
        
        try {
            const data = dummyData[id] || { messages: [], title: "Loaded Conversation" };

            if (data.messages) {
                this.history = data.messages;
                this.title = data.title;
                this.titleElement.textContent = this.title;
                this.isNew = false;

                this.messagesContainer.innerHTML = "";
                this.history.forEach(msg => {
                    if (msg.role !== "system") {
                        this.appendMessage(msg.role, msg.content, msg.sources || [], msg.time || null);
                    }
                });
            }
        } catch (e) {
            this.appendMessage("assistant", "Error loading conversation: " + e.message);
        }
    }

    async saveConversation() {
        if (this.history.length === 0) return;

        // Generate title if new
        if (this.isNew) {
            const firstUserMsg = this.history.find(m => m.role === "user");
            this.title = firstUserMsg ? firstUserMsg.content.substring(0, 30) + "..." : "New Conversation";
            this.titleElement.textContent = this.title;
            this.isNew = false;
        }

        // SIMULATION: Do not call backend, just refresh UI if list open
        if (conversationListPanel && conversationListPanel.style.display === "flex") loadConversations();
    }

    async sendMessage(input, sendBtn) {
        const text = input.value.trim();
        if (!text) return;
        input.value = ""; input.style.height = "auto";

        this.appendMessage("user", text);
        this.history.push({ role: "user", content: text });

        this.saveConversation();

        sendBtn.disabled = true;
        const typingEl = this.showTyping();
        const timerSpan = typingEl.querySelector("#rag-timer");
        const startTime = Date.now();

        const timerInterval = setInterval(() => {
            const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
            if (timerSpan) timerSpan.textContent = `${elapsed}s`;
        }, 100);

        try {
            // SIMULATION: Simulate AI response based on keywords and settings
            await new Promise(resolve => setTimeout(resolve, 1500)); 
            
            clearInterval(timerInterval);
            typingEl.remove();

            const finalTime = ((Date.now() - startTime) / 1000).toFixed(1);
            
            const responseData = this.simulateResponse(text, this.strictCheck.checked);

            this.appendMessage("assistant", responseData.answer, responseData.sources, finalTime);
            this.history.push({
                role: "assistant",
                content: responseData.answer,
                sources: responseData.sources,
                time: finalTime
            });

            this.saveConversation();

        } catch (e) {
            clearInterval(timerInterval);
            typingEl.remove();
            this.appendMessage("assistant", "Error: " + e.message);
        } finally { sendBtn.disabled = false; }
    }
    
    simulateResponse(query, isStrict) {
        query = query.toLowerCase();
        let answer = "I've searched the documents but could not find a relevant answer to your request.";
        let sources = [];
        
        if (query.includes("strict mode") && isStrict) {
             answer = "As **Strict Mode** is enabled, I must refuse to answer unless information is explicitly found in your documents. Since this is a general question, I cannot proceed.";
        } else if (query.includes("strict mode") && !isStrict) {
             answer = "When **Strict Mode** is enabled, the AI will *refuse* to answer if it cannot find the information in your documents. This is critical for technical work where 'hallucinations' are unacceptable.";
             sources.push({ source: "USER_MANUAL.md" });
        } else if (query.includes("launcher")) {
            answer = "The AION Launcher is the floating button at the bottom-right of your screen. Clicking it opens the main Compass Chat Window. It also features an interactive hover animation.";
            sources.push({ source: "USER_MANUAL.md", section_reference: "The Launcher" });
        } else if (query.includes("reset vectors")) {
            answer = "The **Reset Vectors** option wipes the **Semantic Vector Store**. This is the 'nuclear option' that deletes all learned knowledge and should only be used if you want to re-index everything from scratch.";
            sources.push({ source: "USER_MANUAL.md", section_reference: "The Settings Window" });
        } else if (query.includes("reset db")) {
            answer = "Reset DB clears the application database (notes, logs, and chat history). It resets the system's 'short-term memory' without deleting the actual learned knowledge (vectors).";
            sources.push({ source: "USER_MANUAL.md", section_reference: "The Settings Window" });
        } else if (query.includes("citation")) {
            answer = "Every claim made by the AI includes a citation (e.g., `[Source: Manual.pdf]`). Clicking a citation instantly opens the source document in the Viewer and scrolls to the exact relevant section.";
            sources.push({ source: "USER_MANUAL.md", section_reference: "Citations" });
        } else if (query.includes("preview") || query.includes("dry run")) {
            answer = "Before committing a file, the **Preview / Dry Run (Eye Icon)** lets the system read it to tell you if the text is extractable and how many chunks it will generate. This helps prevent 'garbage in, garbage out'.";
            sources.push({ source: "USER_MANUAL.md", section_reference: "The Documents for Uploading Window" });
        }
        
        return { answer: answer, sources: sources };
    }

    appendMessage(role, text, sources = [], time = null) {
        const msgDiv = document.createElement("div");
        msgDiv.className = `rag-message ${role}`;

        const contentWrapper = document.createElement("div");
        contentWrapper.className = "rag-msg-content";

        const label = document.createElement("div");
        label.className = "rag-msg-label";
        label.textContent = role === "user" ? "PROMPT" : "RESPONSE";
        contentWrapper.appendChild(label);

        const bubble = document.createElement("div");
        bubble.className = "rag-bubble";

        // Markdown parsing (simple)
        let html = (text || "")
            .replace(/\n/g, "<br/>")
            .replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>")
            .replace(/`([^`]+)`/g, "<code style='background:rgba(0,0,0,0.1);padding:2px 4px;border-radius:3px'>$1</code>");
            
        // Append citations to the text if present
        if (sources && sources.length > 0) {
            html += sources.map(s => ``).join('');
        }

        bubble.innerHTML = html;

        // We use the appended text citation style, but still retain the citationsDiv structure for better visibility
        if (sources && sources.length > 0) {
            const citationsDiv = document.createElement("div");
            citationsDiv.className = "rag-citations";
            citationsDiv.innerHTML = `<div style="margin-bottom: 4px; font-weight: 600;">Citations:</div>` +
                sources.map(s => {
                    const label = s.table ? `${s.table}` : (s.source || "Unknown Source");
                    const ref = s.section_reference ? ` - ${s.section_reference}` : "";
                    return `<div class="rag-citation-item" style="cursor: pointer;" title="Click to open document viewer">📄 ${label}${ref}</div>`;
                }).join("");
            bubble.appendChild(citationsDiv);
            
            // Add click listener to citations to simulate opening the doc viewer
            citationsDiv.querySelectorAll('.rag-citation-item').forEach(item => {
                item.addEventListener('click', (e) => {
                    const sourceName = item.textContent.match(/📄 (.*?)( - | \[cite)/)?.[1] || "Document Preview";
                    if (sourceName === "USER_MANUAL.md") {
                        createHelpViewer();
                    } else if (sourceName.endsWith('.pdf')) {
                        createDocViewer('f1', sourceName); // Use generic file ID for simulation
                    }
                    e.stopPropagation();
                });
            });
        }

        if (time) {
            const timeDiv = document.createElement("div");
            timeDiv.style.fontSize = "10px";
            timeDiv.style.color = "#aaa";
            timeDiv.style.marginTop = "4px";
            timeDiv.style.textAlign = "right";
            timeDiv.textContent = `Generated in ${time}s`;
            bubble.appendChild(timeDiv);
        }

        // Add Actions (Copy/Download) for Assistant only
        if (role === "assistant") {
            const actionsDiv = document.createElement("div");
            actionsDiv.className = "rag-msg-actions";
            actionsDiv.style.display = "flex";
            actionsDiv.style.gap = "8px";
            actionsDiv.style.marginTop = "8px";
            actionsDiv.style.justifyContent = "flex-end"; // Align right

            // Copy Button (Copies formatted answer)
            const copyBtn = document.createElement("button");
            copyBtn.className = "rag-action-btn";
            copyBtn.innerHTML = "📋";
            copyBtn.title = "Copy formatted answer to Clipboard";
            copyBtn.onclick = () => {
                // Get only the text content without HTML tags or citation wrappers, then copy
                const textToCopy = bubble.textContent.split('Citations:')[0].trim();
                navigator.clipboard.writeText(textToCopy).then(() => {
                    const original = copyBtn.innerHTML;
                    copyBtn.innerHTML = "✅";
                    setTimeout(() => copyBtn.innerHTML = original, 2000);
                });
            };

            // Download Button
            const dlBtn = document.createElement("button");
            dlBtn.className = "rag-action-btn";
            dlBtn.innerHTML = "💾";
            dlBtn.title = "Download Response";
            dlBtn.onclick = () => {
                const textToDownload = bubble.textContent.split('Citations:')[0].trim();
                const blob = new Blob([textToDownload], { type: "text/plain" });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = `response_${Date.now()}.txt`;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                URL.revokeObjectURL(url);
            };

            actionsDiv.append(copyBtn, dlBtn);
            bubble.appendChild(actionsDiv);
        }

        contentWrapper.appendChild(bubble);
        msgDiv.appendChild(contentWrapper);
        this.messagesContainer.appendChild(msgDiv);
        this.messagesContainer.scrollTop = this.messagesContainer.scrollHeight;
    }

    showTyping() {
        const typing = document.createElement("div");
        typing.className = "rag-message assistant";

        const contentWrapper = document.createElement("div");
        contentWrapper.className = "rag-msg-content";

        const label = document.createElement("div");
        label.className = "rag-msg-label";
        label.textContent = "RESPONSE";
        contentWrapper.appendChild(label);

        const bubble = document.createElement("div");
        bubble.className = "rag-bubble";
        bubble.style.color = "#888";
        bubble.style.fontStyle = "italic";
        bubble.innerHTML = `Thinking... <span id="rag-timer" style="font-size:10px; margin-left:5px; color:#aaa">0.0s</span>`;

        contentWrapper.appendChild(bubble);
        typing.appendChild(contentWrapper);

        this.messagesContainer.appendChild(typing);
        this.messagesContainer.scrollTop = this.messagesContainer.scrollHeight;
        return typing;
    }

    close() {
        this.panel.remove();
        activeWindows = activeWindows.filter(w => w !== this);
    }

    downloadHistory() {
        if (!this.history || this.history.length === 0) {
            alert("No conversation to download.");
            return;
        }

        let text = `Conversation: ${this.title}\nDate: ${new Date().toLocaleString()}\n\n`;
        this.history.forEach(msg => {
            let content = msg.content;
            if (msg.sources && msg.sources.length > 0) {
                // Add citations clearly for the downloaded text file
                content += "\nCitations: " + msg.sources.map(s => `${s.source}${s.section_reference ? ` (${s.section_reference})` : ''}`).join(', ');
            }
            text += `[${msg.role.toUpperCase()}]\n${content}\n\n`;
        });

        const blob = new Blob([text], { type: "text/plain" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `conversation_${this.id.substring(0, 8)}.txt`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }
}

// =========================================
//  SETTINGS PANEL
// =========================================

function createSettingsPanel() {
    if (settingsPanel) {
        settingsPanel.style.display = "flex";
        bringToFront(settingsPanel);
        return;
    }

    settingsPanel = document.createElement("div");
    settingsPanel.className = "rag-panel";
    settingsPanel.style.width = "340px";
    settingsPanel.style.height = "auto"; // Fit content height
    settingsPanel.style.bottom = "auto"; // Override CSS bottom: 100px to prevent stretching
    settingsPanel.style.zIndex = getNextZIndex();
    settingsPanel.style.top = "80px"; settingsPanel.style.left = "80px";

    const header = document.createElement("div");
    header.className = "rag-header";
    header.innerHTML = `<div class="rag-title">Settings</div>`;

    const controls = document.createElement("div");
    controls.style.display = "flex";

    const minBtn = document.createElement("button");
    minBtn.className = "rag-btn-icon"; minBtn.innerHTML = "−";
    minBtn.onclick = (e) => {
        e.stopPropagation(); settingsPanel.classList.toggle("rag-collapsed");
    };

    const closeBtn = document.createElement("button");
    closeBtn.className = "rag-btn-icon"; closeBtn.innerHTML = "×";
    closeBtn.onclick = () => settingsPanel.style.display = "none";

    controls.append(minBtn, closeBtn);
    header.appendChild(controls);

    const content = document.createElement("div");
    content.style.padding = "20px";
    content.style.display = "grid";
    content.style.gridTemplateColumns = "1fr 1fr";
    content.style.gap = "15px";
    content.style.overflowY = "auto";

    const createBigBtn = (icon, label, onClick) => {
        const btn = document.createElement("button");
        btn.style.display = "flex";
        btn.style.flexDirection = "column";
        btn.style.alignItems = "center";
        btn.style.justifyContent = "center";
        btn.style.padding = "15px";
        btn.style.border = "1px solid var(--rag-border)";
        btn.style.borderRadius = "8px";
        btn.style.background = "var(--rag-bg-secondary)";
        btn.style.cursor = "pointer";
        btn.style.color = "var(--rag-text)";
        btn.onclick = onClick;

        const iconDiv = document.createElement("div");
        iconDiv.style.fontSize = "24px";
        iconDiv.style.marginBottom = "8px";
        iconDiv.innerHTML = icon;

        const labelDiv = document.createElement("div");
        labelDiv.style.fontSize = "12px";
        labelDiv.textContent = label;

        btn.append(iconDiv, labelDiv);
        return btn;
    };

    // 1. List Documents
    content.append(createBigBtn("📂", "List Documents", (e) => {
        e.stopPropagation(); toggleFileList();
    }));

    // 2. Conversations
    content.append(createBigBtn("💬", "Conversations", (e) => {
        e.stopPropagation(); toggleConversationList();
    }));

    // 3. Upload
    content.append(createBigBtn("☁️", "Upload Files", (e) => {
        e.stopPropagation();
        const fileInput = document.createElement("input");
        fileInput.type = "file"; fileInput.multiple = true;
        fileInput.onchange = (ev) => { if (ev.target.files.length > 0) uploadFiles(ev.target.files); };
        fileInput.click();
    }));

    // 4. Reset DB
    content.append(createBigBtn("🗄️", "Reset DB", (e) => {
        e.stopPropagation(); deleteDB('sql');
    }));

    // 5. Reset Vectors
    content.append(createBigBtn("⚛️", "Reset Vectors", (e) => {
        e.stopPropagation(); deleteDB('chroma');
    }));

    // 6. Theme
    content.append(createBigBtn("☀/🌙", "Toggle Theme", (e) => {
        e.stopPropagation();
        // Toggle theme on body and existing windows
        document.body.classList.toggle("rag-light-theme");
        document.querySelectorAll('.rag-panel, .rag-file-panel, .rag-doc-viewer').forEach(el => el.classList.toggle("rag-light-theme"));
    }));
    
    // 7. Help / User Manual
    content.append(createBigBtn("❓", "Help / User Manual", (e) => {
        e.stopPropagation(); createHelpViewer();
    }));


    const resizer = document.createElement("div");
    resizer.className = "rag-resizer";

    settingsPanel.append(header, content, resizer);
    document.body.appendChild(settingsPanel);

    settingsPanel.onmousedown = () => bringToFront(settingsPanel);
    enableDrag(settingsPanel, header);
    enableResize(settingsPanel, resizer);
}

// =========================================
//  CONVERSATION LIST PANEL
// =========================================

async function toggleConversationList() {
    if (!conversationListPanel) {
        conversationListPanel = document.createElement("div");
        conversationListPanel.className = "rag-file-panel"; // Reuse style
        conversationListPanel.style.zIndex = getNextZIndex();
        // Position side-by-side with Settings Panel
        conversationListPanel.style.top = "80px";
        conversationListPanel.style.left = "450px";

        const header = document.createElement("div");
        header.className = "rag-header";
        header.style.flexDirection = "column";

        const topRow = document.createElement("div");
        topRow.style.display = "flex"; topRow.style.justifyContent = "space-between"; topRow.style.width = "100%";
        topRow.innerHTML = `<div class="rag-title">Conversation History</div>`;

        const controls = document.createElement("div");
        controls.className = "rag-header-actions"; // Use same class as ChatWindow

        const minBtn = document.createElement("button");
        minBtn.className = "rag-btn-icon"; minBtn.innerHTML = "−";
        minBtn.onclick = (e) => {
            e.stopPropagation();
            conversationListPanel.classList.toggle("rag-collapsed");
            minBtn.innerHTML = conversationListPanel.classList.contains("rag-collapsed") ? "□" : "−";
        };

        const closeBtn = document.createElement("button");
        closeBtn.className = "rag-btn-icon"; closeBtn.innerHTML = "×";
        closeBtn.onclick = () => conversationListPanel.style.display = "none";

        controls.append(minBtn, closeBtn);
        topRow.appendChild(controls);

        const searchDiv = document.createElement("div");
        searchDiv.style.width = "100%";
        searchDiv.style.paddingTop = "8px";
        const searchInput = document.createElement("input");
        searchInput.className = "rag-search-input";
        searchInput.placeholder = "Search conversations...";
        searchInput.style.width = "100%"; // Ensure full width
        searchInput.onmousedown = (e) => e.stopPropagation();
        searchInput.addEventListener("input", (e) => {
            clearTimeout(searchTimeout);
            searchTimeout = setTimeout(() => loadConversations(e.target.value), 400);
        });
        searchDiv.appendChild(searchInput);

        header.append(topRow, searchDiv);

        const listContainer = document.createElement("div");
        listContainer.className = "rag-file-list";
        listContainer.id = "rag-conv-list";

        const resizer = document.createElement("div");
        resizer.className = "rag-resizer";

        conversationListPanel.append(header, listContainer, resizer);
        document.body.appendChild(conversationListPanel);

        conversationListPanel.onmousedown = () => bringToFront(conversationListPanel);
        enableDrag(conversationListPanel, header);
        enableResize(conversationListPanel, resizer);
    }

    if (conversationListPanel.style.display === "none" || !conversationListPanel.style.display) {
        conversationListPanel.style.display = "flex";
        bringToFront(conversationListPanel);
        loadConversations();
    } else {
        conversationListPanel.style.display = "none";
    }
}

async function loadConversations(query = "") {
    const listDiv = document.getElementById("rag-conv-list");
    if (!listDiv) return;
    listDiv.innerHTML = "<div style='padding:10px; opacity:0.6;'>Loading...</div>";

    try {
        // SIMULATION START: Hardcoded data to match screenshot/UX
        const data = {
            conversations: [
                { id: "c1", title: "how many documents are categor...", updated_at: "2025-11-25T19:33:21Z" },
                { id: "c2", title: "do you have a document about d...", updated_at: "2025-11-25T17:41:46Z" },
                { id: "c3", title: "how many document are there in...", updated_at: "2025-11-25T17:04:32Z" },
                { id: "c4", title: "is there a document here about...", updated_at: "2025-11-25T16:41:22Z" },
            ]
        };
        // SIMULATION END

        listDiv.innerHTML = "";
        
        // Filter simulation data based on query
        const filteredConversations = data.conversations.filter(c => c.title.toLowerCase().includes(query.toLowerCase()));

        if (filteredConversations && filteredConversations.length > 0) {
            filteredConversations.forEach(conv => {
                const item = document.createElement("div");
                item.className = "rag-file-item";
                item.onclick = () => new ChatWindow(conv.id);

                const info = document.createElement("div");
                // Format date as per screenshot (MM/DD/YYYY, HH:MM:SS PM/AM)
                const dateOptions = { year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true };
                const dateStr = new Date(conv.updated_at).toLocaleDateString('en-US', dateOptions).replace(',', '');
                
                info.innerHTML = `<strong>${conv.title}</strong><br/>
                                  <span style="font-size:11px; color:var(--rag-text-secondary)">
                                    ${dateStr}
                                  </span>`;

                const delBtn = document.createElement("button");
                delBtn.className = "rag-btn-icon"; delBtn.innerHTML = "🗑️";
                delBtn.onclick = (e) => {
                    e.stopPropagation();
                    // SIMULATION: Since we don't have a real DB, we just simulate the deletion
                    alert(`Simulating deletion of conversation: "${conv.title}"`);
                    item.remove();
                };

                item.append(info, delBtn);
                listDiv.appendChild(item);
            });
        } else {
            listDiv.innerHTML = "<div style='padding:10px; opacity:0.6;'>No saved conversations.</div>";
        }
    } catch (e) {
        listDiv.innerHTML = `<div style='padding:10px; color:red'>Error loading conversations: ${e.message}</div>`;
    }
}

async function deleteConversation(id, title) {
    if (!confirm(`Delete conversation "${title}"?`)) return;
    loadConversations();
}

// =========================================
//  FILE LIST PANEL (Refactored for scope)
// =========================================

async function toggleFileList() {
    if (!filePanel) {
        filePanel = document.createElement("div");
        filePanel.className = "rag-file-panel";
        filePanel.style.zIndex = getNextZIndex();
        // Default position
        filePanel.style.top = "80px";
        filePanel.style.left = "50px";

        const header = document.createElement("div");
        header.className = "rag-header";
        header.style.flexDirection = "column";

        const topRow = document.createElement("div");
        topRow.style.display = "flex"; topRow.style.justifyContent = "space-between"; topRow.style.width = "100%";
        topRow.innerHTML = `<div class="rag-title">List of Documents</div>`;

        const controls = document.createElement("div");
        controls.className = "rag-header-actions"; // Use same class as ChatWindow

        const minBtn = document.createElement("button");
        minBtn.className = "rag-btn-icon"; minBtn.innerHTML = "−";
        minBtn.onclick = (e) => {
            e.stopPropagation();
            filePanel.classList.toggle("rag-collapsed");
            minBtn.innerHTML = filePanel.classList.contains("rag-collapsed") ? "□" : "−";
        };

        const closeBtn = document.createElement("button");
        closeBtn.className = "rag-btn-icon"; closeBtn.innerHTML = "×";
        closeBtn.onclick = () => filePanel.style.display = "none";

        controls.append(minBtn, closeBtn);
        topRow.appendChild(controls);

        const searchDiv = document.createElement("div");
        searchDiv.style.width = "100%";
        searchDiv.style.paddingTop = "8px";
        const searchInput = document.createElement("input");
        searchInput.className = "rag-search-input";
        searchInput.placeholder = "Search documents...";
        searchInput.style.width = "100%"; // Ensure full width
        searchInput.onmousedown = (e) => e.stopPropagation();
        searchInput.addEventListener("input", (e) => {
            clearTimeout(searchTimeout);
            searchTimeout = setTimeout(() => loadFiles(e.target.value), 400);
        });
        searchDiv.appendChild(searchInput);

        header.append(topRow, searchDiv);

        const listContainer = document.createElement("div");
        listContainer.className = "rag-file-list";
        listContainer.id = "rag-file-list-container"; // ID for easy access

        const resizer = document.createElement("div");
        resizer.className = "rag-resizer";

        filePanel.append(header, listContainer, resizer);
        document.body.appendChild(filePanel);

        filePanel.onmousedown = () => bringToFront(filePanel);
        enableDrag(filePanel, header);
        enableResize(filePanel, resizer);
    }

    if (filePanel.style.display === "none" || !filePanel.style.display) {
        filePanel.style.display = "flex";
        bringToFront(filePanel);
        loadFiles();
    } else {
        filePanel.style.display = "none";
    }
}

async function loadFiles(query = "") {
    const listDiv = document.getElementById("rag-file-list-container");
    if (!listDiv) return;

    try {
        // SIMULATION START: Hardcoded data to match screenshot/UX
        const data = {
            files: [
                { id: "f1", filename: "RESEARCH - The Definitive Architecture 18Nov2025.pdf", file_size: 305700, page_count: 25 },
                { id: "f2", filename: "RESEARCH - Comprehensive Technical Specification and Strategic Roadmap for the IEMOP 23Nov2025.pdf", file_size: 189100, page_count: 14 },
                { id: "f3", filename: "BRD - FOSA Applicant Databank Resume Parser & Search System 24Nov2025.pdf", file_size: 194000, page_count: 8 },
                { id: "f4", filename: "FOSA – APPLICANT DATABANK - Feature Document Guide 24Nov2025.pdf", file_size: 99500, page_count: 5 }
            ]
        };
        // SIMULATION END
        
        listDiv.innerHTML = "";
        
        // Filter simulation data based on query
        // The manual mentions Semantic Search, so we filter by content matching keywords in the manual
        const filteredFiles = data.files.filter(f => {
            const lowerQuery = query.toLowerCase();
            if (!lowerQuery) return true;
            // Simulated semantic search matches against file names or concepts
            if (f.filename.toLowerCase().includes(lowerQuery)) return true;
            if (lowerQuery.includes("architecture") && f.id === "f1") return true;
            if (lowerQuery.includes("roadmap") && f.id === "f2") return true;
            if (lowerQuery.includes("resume") || lowerQuery.includes("fosa") && (f.id === "f3" || f.id === "f4")) return true;
            return false;
        });


        if (filteredFiles && filteredFiles.length > 0) {
            filteredFiles.forEach(file => {
                const item = document.createElement("div");
                item.className = "rag-file-item";
                item.onclick = () => createDocViewer(file.id, file.filename);

                const info = document.createElement("div");
                info.innerHTML = `<strong>${file.filename}</strong><br/>
                                  <span style="font-size:11px; color:var(--rag-text-secondary)">
                                    ${(file.file_size / 1024).toFixed(1)} KB • ${file.page_count} pgs
                                  </span>`;

                const delBtn = document.createElement("button");
                delBtn.className = "rag-btn-icon"; delBtn.innerHTML = "🗑️";
                delBtn.onclick = (e) => {
                    e.stopPropagation();
                    // SIMULATION: Since we don't have a real DB, we just simulate the deletion
                    alert(`Simulating deletion of file: "${file.filename}"`);
                    item.remove();
                };

                item.append(info, delBtn);
                listDiv.appendChild(item);
            });
        } else {
            listDiv.innerHTML = "<div style='padding:10px; opacity:0.6;'>No files found.</div>";
        }
    } catch (e) {
        listDiv.innerHTML = `<div style='padding:10px; color:red'>Error loading files: ${e.message}</div>`;
    }
}

// =========================================
//  SHARED UTILS & INIT
// =========================================

let zIndexCounter = 1000;
function getNextZIndex() { return ++zIndexCounter; }
function bringToFront(el) { el.style.zIndex = getNextZIndex(); }

function enableDrag(el, handle) {
    let pos1 = 0, pos2 = 0, pos3 = 0, pos4 = 0;
    handle.onmousedown = dragMouseDown;
    function dragMouseDown(e) {
        e.preventDefault();
        pos3 = e.clientX; pos4 = e.clientY;
        document.onmouseup = closeDragElement;
        document.onmousemove = elementDrag;
    }
    function elementDrag(e) {
        e.preventDefault();
        pos1 = pos3 - e.clientX; pos2 = pos4 - e.clientY;
        pos3 = e.clientX; pos4 = e.clientY;
        el.style.top = (el.offsetTop - pos2) + "px";
        el.style.left = (el.offsetLeft - pos1) + "px";
    }
    function closeDragElement() { document.onmouseup = null; document.onmousemove = null; }
}

function enableResize(el, resizer) {
    resizer.addEventListener('mousedown', initResize, false);
    function initResize(e) {
        window.addEventListener('mousemove', Resize, false);
        window.addEventListener('mouseup', stopResize, false);
    }
    function Resize(e) {
        el.style.width = (e.clientX - el.offsetLeft) + 'px';
        el.style.height = (e.clientY - el.offsetTop) + 'px';
    }
    function stopResize(e) {
        window.removeEventListener('mousemove', Resize, false);
        window.removeEventListener('mouseup', stopResize, false);
    }
}

// SIMULATION: Stubbed out real backend functions for UX
async function deleteFile(id, filename) {
    showConfirmationModal(`Delete file "${filename}"?`, async () => {
        // SIMULATION:
        console.log(`[SIMULATED] Deleting file ${id}`);
        loadFiles(); // Refresh list
    });
}

function deleteDB(type) {
    showConfirmationModal(`Reset ${type}? This action cannot be undone.`, async () => {
        // SIMULATION:
        console.log(`[SIMULATED] Resetting ${type} database.`);
        if (type === 'sql') location.reload();
    });
}

// =========================================
//  DOCUMENTS FOR UPLOADING WINDOW
// =========================================

let uploadWindow = null;
let pendingFiles = []; // Array of { file, checked, status }

function openUploadWindow(files) {
    // Remove previously successful uploads from the list
    pendingFiles = pendingFiles.filter(item => item.status !== "Success");

    // Add new files to pending list
    for (let i = 0; i < files.length; i++) {
        // Check for duplicate filenames before adding
        if (!pendingFiles.some(f => f.file.name === files[i].name)) {
            pendingFiles.push({ file: files[i], checked: true, status: "Pending" });
        }
    }
    createUploadWindow();
}

function createUploadWindow() {
    if (uploadWindow) {
        uploadWindow.style.display = "flex";
        renderUploadList();
        bringToFront(uploadWindow);
        return;
    }

    uploadWindow = document.createElement("div");
    uploadWindow.className = "rag-file-panel"; // Inherit styling
    uploadWindow.style.display = "flex"; // Override default display: none
    uploadWindow.style.zIndex = getNextZIndex();
    uploadWindow.style.top = "120px"; uploadWindow.style.left = "150px";
    uploadWindow.style.width = "450px";

    const header = document.createElement("div");
    header.className = "rag-header";
    header.style.flexDirection = "column";

    // Top Row: Title + Window Controls
    const topRow = document.createElement("div");
    topRow.style.display = "flex"; topRow.style.justifyContent = "space-between"; topRow.style.width = "100%";
    topRow.innerHTML = `<div class="rag-title">Documents for Uploading</div>`;

    const winControls = document.createElement("div");
    winControls.className = "rag-header-actions";

    const minBtn = document.createElement("button");
    minBtn.className = "rag-btn-icon"; minBtn.innerHTML = "−";
    minBtn.onclick = (e) => {
        e.stopPropagation();
        uploadWindow.classList.toggle("rag-collapsed");
        minBtn.innerHTML = uploadWindow.classList.contains("rag-collapsed") ? "□" : "−";
    };

    const closeBtn = document.createElement("button");
    closeBtn.className = "rag-btn-icon"; closeBtn.innerHTML = "×";
    closeBtn.onclick = () => uploadWindow.style.display = "none";

    winControls.append(minBtn, closeBtn);
    topRow.appendChild(winControls);

    // Bottom Row: Actions (Upload, Select All)
    const actionRow = document.createElement("div");
    actionRow.style.display = "flex"; actionRow.style.justifyContent = "space-between"; actionRow.style.width = "100%";
    actionRow.style.marginTop = "8px";
    actionRow.style.alignItems = "center";

    // Upload Button
    const uploadBtn = document.createElement("button");
    uploadBtn.textContent = "UPLOAD";
    uploadBtn.style.background = "var(--rag-accent)";
    uploadBtn.style.color = "white";
    uploadBtn.style.border = "none";
    uploadBtn.style.padding = "4px 12px";
    uploadBtn.style.borderRadius = "4px";
    uploadBtn.style.cursor = "pointer";
    uploadBtn.style.fontWeight = "bold";
    uploadBtn.style.fontSize = "12px";
    uploadBtn.onclick = processUploads;

    // Toggle Select All
    const toggleWrap = document.createElement("div");
    toggleWrap.style.display = "flex"; toggleWrap.style.gap = "5px"; toggleWrap.style.alignItems = "center";

    const toggleBtn = document.createElement("input");
    toggleBtn.type = "checkbox";
    toggleBtn.checked = true;
    toggleBtn.onchange = (e) => {
        const checked = e.target.checked;
        pendingFiles.forEach(f => f.checked = checked);
        renderUploadList();
    };
    
    // Checkbox label structure to match screenshot
    const checkboxStyle = `width: 16px; height: 16px; border: 1px solid var(--rag-border); background: var(--rag-input-bg); cursor: pointer;`;

    const toggleLabel = document.createElement("span");
    toggleLabel.textContent = "Select All";
    toggleLabel.style.fontSize = "11px";
    toggleLabel.style.color = "var(--rag-text-muted)";
    
    const visualCheckbox = document.createElement("input");
    visualCheckbox.type = "checkbox";
    visualCheckbox.checked = true;
    visualCheckbox.style.cssText = checkboxStyle;
    visualCheckbox.onchange = toggleBtn.onchange; // Link visual checkbox to logic
    
    toggleWrap.append(visualCheckbox, toggleLabel);
    
    // Add hidden functional checkbox for state management
    toggleWrap.appendChild(toggleBtn);
    toggleBtn.style.display = 'none';

    actionRow.append(uploadBtn, toggleWrap);

    header.append(topRow, actionRow);

    const listContainer = document.createElement("div");
    listContainer.className = "rag-file-list";
    listContainer.id = "rag-upload-list";

    const resizer = document.createElement("div");
    resizer.className = "rag-resizer";

    uploadWindow.append(header, listContainer, resizer);
    document.body.appendChild(uploadWindow);

    uploadWindow.onmousedown = () => bringToFront(uploadWindow);
    enableDrag(uploadWindow, header);
    enableResize(uploadWindow, resizer);

    renderUploadList();
}

function renderUploadList() {
    const listDiv = document.getElementById("rag-upload-list");
    if (!listDiv) return;
    listDiv.innerHTML = "";

    if (pendingFiles.length === 0) {
        // SIMULATION: Add the files from screenshot 7 if the list is empty for initial visualization
        const initialFiles = [
            { file: {name: "RAG ARCHITECTURE DESIGN FOR CHATBOT 25Nov2025.pdf"}, checked: true, status: "Pending" },
            { file: {name: "AION DocRetrieve Compass – System Overview and Functional Description 25Nov2025.pdf"}, checked: true, status: "Pending" },
            { file: {name: "INGESTION REQUIREMENTS for chatbot dms 24Nov2025.pdf"}, checked: true, status: "Pending" }
        ];
        
        // If pendingFiles is truly empty, use the screenshot's list for initial rendering
        if (pendingFiles.length === 0) {
            // We clone the initial list into pendingFiles for the session so it can be manipulated
            pendingFiles = initialFiles.map(f => ({...f, file: { name: f.file.name }}));
        }
    }
    
    const filesToRender = pendingFiles;

    filesToRender.forEach((item, index) => {
        const row = document.createElement("div");
        row.className = "rag-file-item";
        row.style.cursor = "default";
        row.style.display = "flex";
        row.style.alignItems = "center";
        row.style.gap = "10px";

        // 1. Left Controls (Preview, Checkbox)
        const leftControls = document.createElement('div');
        leftControls.style.display = 'flex';
        leftControls.style.gap = '8px';
        leftControls.style.alignItems = 'center';

        // Icon 1: Preview (Dry Run)
        const previewBtn = document.createElement("button");
        previewBtn.className = "rag-btn-icon";
        previewBtn.innerHTML = "👁️";
        previewBtn.title = "Dry Run / Preview";
        previewBtn.onclick = (e) => { e.stopPropagation(); dryRunFile(index); };
        previewBtn.style.opacity = '0.7'; 
        previewBtn.style.padding = '2px 4px';
        previewBtn.style.fontSize = '12px';


        // Icon 2: Checkbox
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.checked = item.checked;
        checkbox.onchange = (e) => { item.checked = e.target.checked; };
        
        leftControls.append(previewBtn, checkbox);

        // 2. File Info
        const infoDiv = document.createElement("div");
        infoDiv.style.flex = "1";
        infoDiv.style.overflow = "hidden";
        
        const nameDiv = document.createElement("div");
        nameDiv.className = "rag-file-name";
        nameDiv.textContent = item.file.name;
        nameDiv.style.marginBottom = '0';
        nameDiv.style.fontWeight = '400';

        const statusDiv = document.createElement("div");
        statusDiv.style.fontSize = "10px";
        statusDiv.style.color = item.status === "Success" ? "#4ade80" : (item.status.startsWith("Error") ? "#ff6b6b" : "var(--rag-text-muted)");
        statusDiv.textContent = item.status;
        
        infoDiv.append(nameDiv, statusDiv);
        
        // 3. Right Controls (Delete)
        const rightControls = document.createElement('div');
        
        // Icon 3: Delete
        const delBtn = document.createElement("button");
        delBtn.className = "rag-btn-icon";
        delBtn.innerHTML = "🗑️";
        delBtn.title = "Remove from list";
        delBtn.style.color = "#ff6b6b";
        delBtn.onclick = (e) => {
            e.stopPropagation();
            if (confirm(`Remove "${item.file.name}" from upload list?`)) {
                pendingFiles.splice(index, 1);
                renderUploadList();
            }
        };
        delBtn.style.opacity = '0.7'; 
        delBtn.style.padding = '2px 4px';
        delBtn.style.fontSize = '12px';

        rightControls.append(delBtn);

        row.append(leftControls, infoDiv, rightControls);
        listDiv.appendChild(row);
    });
}

async function dryRunFile(index) {
    const item = pendingFiles[index];
    item.status = "Checking...";
    renderUploadList();

    // SIMULATION: Simulate check time
    await new Promise(resolve => setTimeout(resolve, 1000));
    
    // Simulate a successful check
    item.status = `Valid (12 chunks)`;

    renderUploadList();
}

async function processUploads() {
    const toUpload = pendingFiles.filter(f => f.checked && f.status !== 'Success');
    if (toUpload.length === 0) {
        alert("No pending files selected for upload.");
        return;
    }

    // Process sequentially to show progress
    for (const item of toUpload) {
        item.status = "Uploading...";
        renderUploadList();

        // SIMULATION: Simulate upload time
        await new Promise(resolve => setTimeout(resolve, 2000));
        
        item.status = "Success";
        renderUploadList();
    }

    // Refresh main file list if open
    if (filePanel && filePanel.style.display === "flex") loadFiles();
}

// Redirect old uploadFiles call to new window
function uploadFiles(files) {
    openUploadWindow(files);
}

function showConfirmationModal(msgHtml, onConfirm) {
    const overlay = document.createElement("div");
    overlay.style.position = "fixed"; overlay.style.top = "0"; overlay.style.left = "0"; overlay.style.width = "100%"; overlay.style.height = "100%";
    overlay.style.background = "rgba(0,0,0,0.5)"; overlay.style.zIndex = "99999";
    overlay.style.display = "flex"; overlay.style.justifyContent = "center"; overlay.style.alignItems = "center";

    const box = document.createElement("div");
    box.style.background = "var(--rag-panel-bg, #fff)"; box.style.padding = "20px"; box.style.borderRadius = "8px";
    box.style.color = "var(--rag-text, #333)";

    const msg = document.createElement("div");
    msg.innerHTML = msgHtml;

    const btns = document.createElement("div");
    btns.style.marginTop = "20px"; btns.style.display = "flex"; btns.style.gap = "10px"; btns.style.justifyContent = "center";

    const cancel = document.createElement("button"); cancel.textContent = "Cancel";
    cancel.onclick = () => overlay.remove();
    cancel.style.padding = "8px 15px"; cancel.style.borderRadius = "4px"; cancel.style.border = "1px solid var(--rag-border)"; cancel.style.background = "var(--rag-input-bg)"; cancel.style.color = "var(--rag-text)"; cancel.style.cursor = "pointer";

    const ok = document.createElement("button"); ok.textContent = "Confirm";
    ok.style.background = "red"; ok.style.color = "white";
    ok.style.padding = "8px 15px"; ok.style.borderRadius = "4px"; ok.style.border = "none"; ok.style.cursor = "pointer";
    ok.onclick = () => { onConfirm(); overlay.remove(); };

    btns.append(cancel, ok);
    box.append(msg, btns);
    overlay.append(box);
    document.body.appendChild(overlay);
}

// SIMULATION: Doc Viewer Content
async function createDocViewer(id, filename) {
    // Check if already open
    const existing = document.querySelector(".rag-doc-viewer");
    if (existing) existing.remove(); // Remove old viewer to open a new one (simplifies simulation)

    const viewer = document.createElement("div");
    viewer.className = "rag-doc-viewer";
    viewer.style.zIndex = getNextZIndex();
    viewer.style.top = "50px"; viewer.style.left = "500px"; // Adjusted default position
    viewer.style.width = "600px"; viewer.style.height = "600px";


    const header = document.createElement("div");
    header.className = "rag-header";
    header.style.flexDirection = "column";

    const topRow = document.createElement("div");
    topRow.style.display = "flex"; topRow.style.justifyContent = "space-between"; topRow.style.width = "100%";
    topRow.innerHTML = `<div class="rag-title">${filename}</div>`;

    const controls = document.createElement("div");
    controls.className = "rag-header-actions";
    
    // Add missing controls from screenshot 10: up, down, save
    const upBtn = document.createElement("button");
    upBtn.className = "rag-btn-icon"; upBtn.innerHTML = "⬆"; upBtn.title = "Find Previous";
    const downBtn = document.createElement("button");
    downBtn.className = "rag-btn-icon"; downBtn.innerHTML = "⬇"; downBtn.title = "Find Next";
    const saveBtn = document.createElement("button");
    saveBtn.className = "rag-btn-icon"; saveBtn.innerHTML = "💾"; saveBtn.title = "Download Content (.txt)";


    const minBtn = document.createElement("button");
    minBtn.className = "rag-btn-icon"; minBtn.innerHTML = "−";
    minBtn.onclick = (e) => {
        e.stopPropagation();
        viewer.classList.toggle("rag-collapsed");
        minBtn.innerHTML = viewer.classList.contains("rag-collapsed") ? "□" : "−";
    };

    const closeBtn = document.createElement("button");
    closeBtn.className = "rag-btn-icon"; closeBtn.innerHTML = "×";
    closeBtn.onclick = () => viewer.remove();

    controls.append(minBtn, closeBtn);
    topRow.appendChild(controls);

    // --- Search & Navigation Bar ---
    const searchDiv = document.createElement("div");
    searchDiv.style.width = "100%";
    searchDiv.style.paddingTop = "8px";
    searchDiv.style.display = "flex";
    searchDiv.style.gap = "5px";
    searchDiv.style.alignItems = "center";

    const searchInput = document.createElement("input");
    searchInput.className = "rag-search-input";
    searchInput.placeholder = "Search in document...";
    searchInput.onmousedown = (e) => e.stopPropagation();
    searchInput.style.flex = 1;
    
    // Replicate screenshot 10 controls here: [⬆] [⬇] [💾] [Search Input] [−] [x]
    const screen10Controls = document.createElement('div');
    screen10Controls.style.display = 'flex';
    screen10Controls.style.gap = '5px';
    screen10Controls.style.alignItems = 'center';
    screen10Controls.appendChild(upBtn);
    screen10Controls.appendChild(downBtn);
    screen10Controls.appendChild(saveBtn);
    screen10Controls.appendChild(searchInput);
    screen10Controls.appendChild(minBtn);
    screen10Controls.appendChild(closeBtn);
    
    header.append(topRow, screen10Controls);

    const content = document.createElement("div");
    content.className = "rag-doc-content";
    content.textContent = "Loading...";

    const resultsDiv = document.createElement("div");
    resultsDiv.className = "rag-doc-results";
    resultsDiv.style.height = "150px";
    resultsDiv.style.borderTop = "1px solid var(--rag-border)";
    resultsDiv.style.display = "none";

    const resizer = document.createElement("div");
    resizer.className = "rag-resizer";

    viewer.append(header, content, resultsDiv, resizer);
    document.body.appendChild(viewer);

    viewer.onmousedown = () => bringToFront(viewer);
    enableDrag(viewer, header);
    enableResize(viewer, resizer);

    // --- Logic ---
    let fullText = "";
    
    // Simulated Content based on RESEARCH - The Definitive Architecture 18Nov2025.pdf (Screenshot 10)
    const simulatedContent = `The Definitive Architecture: A Local-First, Profile-Driven Generative AI Workspace 1. Executive Vision: The Local-First, Portable RAG Workspace 1.1. Document Purpose & Audience
    
    This document presents the definitive, implementation-ready technology architecture for a "**Local-First Retrieval-Augmented Generation (RAG) Workspace**". It serves as the single source of truth for all technical and architectural decisions, synthesizing the robust, task-safe process design of the "GenAI DMS Blueprint" 1 with the modular, extensible, and universal principles of the "Universal Modular Intelligence (UMI) Framework".
    
    The contents herein are intended to be implementation-ready and minimize ambiguity during development. The primary audience for this blueprint includes software and solution architects, backend, frontend, and machine learning developers, and technical product owners who require an authoritative reference for implementation, evaluation, and onboarding contributors.
    
    1.2. Core Architectural Principles (The Axioms)
    
    All downstream technical decisions presented in this blueprint are extensions of five non-negotiable architectural principles, or "axioms." These constraints are derived from the system’s core goals and hard constraints.
    
    - **Axiom 1: Local-First by Default** The system must be 100% functional in an offline, local-first environment. This is the central architectural driver.
    
    - **Axiom 2: Strict Data Partitioning** All user profile data and document vectors must be cryptographically segregated from other tenant data, even in a shared deployment environment.
    
    - **Axiom 3: Security-First RAG** The RAG pipeline must adhere to strict security protocols to prevent data leakage and unauthorized access to document chunks during retrieval and generation.
    
    - **Axiom 4: Open and Portable** All components must utilize open standards and formats to ensure the entire workspace is portable across different hardware and operating systems.
    
    - **Axiom 5: Extensibility and Modularity** The core RAG pipeline must support easy integration of new vector models, new retrieval strategies, and specialized post-processing modules without requiring major system rebuilds.`;

    if (filename.includes("Architecture")) {
        fullText = simulatedContent;
    } else {
        fullText = `Content for ${filename} (ID: ${id}) is not mocked. This document viewer is functional for drag, resize, and search simulation.`;
    }
    content.textContent = fullText;

    let matches = [];
    let currentMatchIdx = -1;

    // Download Handler
    saveBtn.onclick = (e) => {
        e.stopPropagation();
        const blob = new Blob([fullText], { type: "text/plain" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = filename.replace(/\.pdf$/i, ".txt");
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    };

    // Highlight & Search Logic
    function performSearch() {
        const q = searchInput.value.trim();
        
        // Reset to clean text
        content.textContent = fullText;
        matches = [];
        currentMatchIdx = -1;
        resultsDiv.style.display = "none";

        if (!q) return;

        // 1. Highlight Text (Client-side)
        const regex = new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi');
        
        const tempDiv = document.createElement('div');
        tempDiv.innerHTML = fullText.replace(/\n/g, '<br>').replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
        
        highlightSearchTerms(tempDiv, q);

        content.innerHTML = tempDiv.innerHTML;


        matches = content.querySelectorAll(".rag-highlight");

        if (matches.length > 0) {
            nextMatch();
        }

        // 2. Semantic Search (Backend) - Simulated
        resultsDiv.style.display = "block";
        resultsDiv.innerHTML = "<div style='padding:10px; opacity:0.6;'>Simulated semantic search results would appear here.</div>";

    }

    function nextMatch() {
        if (matches.length === 0) return;
        if (currentMatchIdx >= 0) matches[currentMatchIdx].classList.remove("active");

        currentMatchIdx = (currentMatchIdx + 1) % matches.length;

        const el = matches[currentMatchIdx];
        el.classList.add("active");
        el.scrollIntoView({ behavior: "smooth", block: "center" });
    }

    function prevMatch() {
        if (matches.length === 0) return;
        if (currentMatchIdx >= 0) matches[currentMatchIdx].classList.remove("active");

        currentMatchIdx = (currentMatchIdx - 1 + matches.length) % matches.length;

        const el = matches[currentMatchIdx];
        el.classList.add("active");
        el.scrollIntoView({ behavior: "smooth", block: "center" });
    }

    // Event Listeners
    searchInput.onkeydown = (e) => {
        if (e.key === "Enter") performSearch();
    };

    downBtn.onclick = (e) => { e.stopPropagation(); nextMatch(); };
    upBtn.onclick = (e) => { e.stopPropagation(); prevMatch(); };
}


// =========================================
//  HELP VIEWER (MANUAL)
// =========================================

// Full content of the USER_MANUAL.md is defined here for the simulation
const USER_MANUAL_CONTENT = `# AION DocRetrieve Compass - User Operations Manual
**Tagline:** AI-assisted document retrieval and navigation.

**Orlee Ninon**<br>**Author | Systems Developer (Software Architect/Designer)**<br>**AION DocRetrieve Compass @2025 TM**

---

## 1. Introduction: Deceptively Simple, Powerfully Deep

Welcome to **AION DocRetrieve Compass** (AION stands for *Orlee Ninon Artificial Intelligence*).

At first glance, AION appears to be nothing more than a discreet, floating launcher icon at the bottom-right of your screen. It sits quietly, designed not to intrude on your work.

**But click that icon, and you unlock a comprehensive AI-powered knowledge system.**

What looks like a simple chat widget is actually a sophisticated **Retrieval-Augmented Generation (RAG)** engine capable of ingesting, analyzing, and navigating your complex document libraries. It doesn't just "chat"—it reads, understands, cites, and helps you navigate deep into your technical documents, reports, and data.

## 2. Getting Started

### The Launcher
Your entry point is the **AION Launcher**—a floating button with a 3D border and interactive hover animation.
- **Click once** to open the main Compass interface.
- **Drag it** to any position on the screen that suits your workflow.
- **Visual Feedback**: The icon animates when hovered, signaling it is ready to assist.

## 3. The Main Interface: Your Command Center

Once launched, you are presented with the **Compass Chat Window**. This is your primary workspace.

### Core Features
* **AI Chat**: Ask natural language questions about your uploaded documents. The AI answers based *only* on the facts found in your files.
* **Citations**: Every claim made by the AI includes a citation (e.g., \`[Source: Manual.pdf]\`). These aren't just text—they are interactive links. Clicking a citation instantly opens the source document in the Viewer and scrolls to the exact relevant section.
* **Strict Mode**: A checkbox in the controls bar. When checked, the AI will *refuse* to answer if it cannot find the information in your documents. This is critical for technical work where "hallucinations" (made-up facts) are unacceptable.
* **Chain of Thought (CoT)**: Behind the scenes, the AI performs a "Chain of Thought" process. It internally breaks down your question, searches for evidence, verifies the facts, and then constructs the final answer. This ensures high-accuracy responses, even though the internal monologue is hidden to keep your interface clean.

### Chat Controls
* **Copy Icon**: Located on every AI response bubble. Click this to copy the formatted answer (including markdown tables and lists) to your clipboard for easy pasting into reports or emails.
* **Download History**: A download button (⬇️) in the header allows you to save the entire current conversation history as a text file. This is perfect for keeping a record of research sessions or compliance audits.

## 4. The Settings Window

Accessible via the gear icon or menu, the Settings Window creates a central hub for managing the system. It features 6 key controls, each unlocking a specific capability:

1.  **📂 List Documents**: Opens the **Knowledge Base** window. This is your master list of all ingested files. Use this to verify what the AI "knows" or to find specific documents to read manually.
2.  **💬 Conversations**: Opens the **History** window. This archive contains all your past chat sessions. You can search through them to find a specific answer you got weeks ago, or resume a conversation right where you left off.
3.  **☁️ Upload Files**: Launches the **"Documents for Uploading"** manager. This is the gateway for adding new knowledge to the system.
4.  **🗄️ Reset DB**: Clears the application database (notes, logs, and chat history). This effectively resets the system's "short-term memory" without deleting the actual learned knowledge (vectors). Use this to clear clutter.
5.  **⚛️ Reset Vectors**: Wipes the **Semantic Vector Store**. This is the "nuclear option" that deletes all learned knowledge. Use this only if you want to re-index everything from scratch or completely clear the system's long-term memory.
6.  **☀️/🌙 Toggle Theme**: Switches the entire UI between a professional **Dark Mode** (default, optimized for focus) and a high-contrast **Light Mode** (optimized for readability in bright environments).
7.  **❓ Help / User Manual**: Launches this very document in a dedicated viewer. It features full search capabilities, allowing you to find answers about the system's operation without leaving the app.

## 5. Managing Your Knowledge (Documents)

### The "Documents for Uploading" Window
Click the **Upload (Cloud)** button or the **Clip** icon to open the upload manager. This window is full of hidden utilities:
1.  **Preview / Dry Run (Eye Icon)**: Before you commit a file to the database, click this to let the system "read" it. It will tell you if the text is extractable and how many chunks it will generate. This prevents "garbage in, garbage out."
2.  **Selection Checkboxes**: Batch select which files you want to process. You can load 50 files but only choose to upload 5 of them now.
3.  **Pending Mode**: You can close this window and come back later; your selected files will remain in the "Pending" list until you are ready to upload.
4.  **Auto-Cleanup**: Successfully uploaded files are automatically cleared from the list the next time you open the window, keeping your workspace tidy.

### The List Documents Window
This is your **Knowledge Base**.
- **Semantic Search**: Use the search bar to find documents not just by name, but by their *content*. Searching for "safety" might find "Protocol_v2.pdf" even if the word "safety" isn't in the filename.
- **Delete**: Remove obsolete documents from the system using the trash icon. This removes them from both the list and the AI's memory.
- **Open**: Click any file to launch the **Document Viewer**.

## 6. The Document Viewer: Deep Navigation

This is where AION DocRetrieve Compass truly shines. It's not just a PDF reader; it's a semantic navigation tool.

### Semantic Search & Navigation
At the top of the viewer, you'll find a search bar. This isn't a standard "Find" (Ctrl+F).
- **Type a concept**, not just a keyword.
- **Semantic Results**: The bottom panel will show you the most relevant sections of the document based on meaning.
- **Highlight Navigation**: Use the **Up (⬆)** and **Down (⬇)** arrows to jump between occurrences of your search terms in the text. This allows you to speed-read through long documents, stopping only at relevant sections.

### Download Content
Need the raw text? Click the **Floppy Disk (💾)** icon to download the extracted content of the document as a \`.txt\` file. This is useful for extracting clean text from complex PDFs or Word docs for use in other applications.

## 7. Conversation History

Never lose a thought. The **Conversation History** window tracks your sessions.
- **Resume**: Click any past conversation to load it back into the main chat window. The context is restored, so the AI remembers what you were talking about.
- **Search**: Use the semantic search bar to find past conversations based on topics you discussed.
- **Delete**: Remove old or irrelevant sessions to keep your history clean.

---

**AION DocRetrieve Compass** is designed to be your silent partner—unobtrusive when idle, but indispensable when you need to find a needle in a haystack of documents.
`;
// END OF USER_MANUAL_CONTENT

async function createHelpViewer() {
    // Check if already open
    const existing = document.getElementById("rag-help-viewer");
    if (existing) {
        bringToFront(existing);
        return;
    }

    const viewer = document.createElement("div");
    viewer.id = "rag-help-viewer";
    viewer.className = "rag-doc-viewer"; // Reuse doc viewer styling
    viewer.style.zIndex = getNextZIndex();
    viewer.style.top = "60px"; viewer.style.left = "60px";
    viewer.style.width = "600px"; viewer.style.height = "700px";

    const header = document.createElement("div");
    header.className = "rag-header";
    header.style.flexDirection = "column";

    const topRow = document.createElement("div");
    topRow.style.display = "flex"; topRow.style.justifyContent = "space-between"; topRow.style.width = "100%";
    topRow.innerHTML = `<div class="rag-title">User Operations Manual</div>`;

    const controls = document.createElement("div");
    controls.className = "rag-header-actions";

    const minBtn = document.createElement("button");
    minBtn.className = "rag-btn-icon"; minBtn.innerHTML = "−";
    minBtn.onclick = (e) => {
        e.stopPropagation();
        viewer.classList.toggle("rag-collapsed");
        minBtn.innerHTML = viewer.classList.contains("rag-collapsed") ? "□" : "−";
    };

    const closeBtn = document.createElement("button");
    closeBtn.className = "rag-btn-icon"; closeBtn.innerHTML = "×";
    closeBtn.onclick = () => viewer.remove();

    controls.append(minBtn, closeBtn);
    topRow.appendChild(controls);

    // --- Search & Navigation Bar ---
    const searchDiv = document.createElement("div");
    searchDiv.style.width = "100%";
    searchDiv.style.paddingTop = "8px";
    searchDiv.style.display = "flex";
    searchDiv.style.gap = "5px";
    searchDiv.style.alignItems = "center";

    const btnStyle = "padding: 4px 8px; background: var(--rag-btn-hover); border: 1px solid var(--rag-border); border-radius: 6px; cursor: pointer; color: var(--rag-text);";

    const downBtn = document.createElement("button");
    downBtn.innerHTML = "⬇"; downBtn.style.cssText = btnStyle; downBtn.title = "Find Next";

    const upBtn = document.createElement("button");
    upBtn.innerHTML = "⬆"; upBtn.style.cssText = btnStyle; upBtn.title = "Find Previous";

    const dlBtn = document.createElement("button");
    dlBtn.innerHTML = "💾"; dlBtn.style.cssText = btnStyle; dlBtn.title = "Download Manual";

    const searchInput = document.createElement("input");
    searchInput.className = "rag-search-input";
    searchInput.placeholder = "Search manual...";
    searchInput.onmousedown = (e) => e.stopPropagation();
    searchInput.style.flex = 1;

    searchDiv.append(upBtn, downBtn, dlBtn, searchInput);
    
    // Adjusted header to include topRow and searchDiv
    header.append(topRow, searchDiv); 

    const content = document.createElement("div");
    content.className = "rag-doc-content";
    content.textContent = "Loading Manual...";
    content.style.whiteSpace = "pre-wrap"; // Preserve formatting

    const resultsDiv = document.createElement("div");
    resultsDiv.className = "rag-doc-results";
    resultsDiv.style.height = "100px";
    resultsDiv.style.borderTop = "1px solid var(--rag-border)";
    resultsDiv.style.display = "none";

    const resizer = document.createElement("div");
    resizer.className = "rag-resizer";

    viewer.append(header, content, resultsDiv, resizer);
    document.body.appendChild(viewer);

    viewer.onmousedown = () => bringToFront(viewer);
    enableDrag(viewer, header);
    enableResize(viewer, resizer);

    // --- Logic ---
    let fullText = USER_MANUAL_CONTENT;
    let matches = [];
    let currentMatchIdx = -1;

    // Load Content
    try {
        // Render Markdown
        content.innerHTML = parseMarkdown(fullText);
        content.style.whiteSpace = "normal"; // Use normal whitespace for HTML
    } catch (e) {
        content.textContent = "Error loading manual: " + e.message;
    }

    // Download Handler
    dlBtn.onclick = (e) => {
        e.stopPropagation();
        const blob = new Blob([fullText], { type: "text/plain" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "AION_User_Manual.md";
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    };

    // Highlight & Search Logic
    function performSearch() {
        const q = searchInput.value.trim();

        // Reset to clean rendered HTML
        content.innerHTML = parseMarkdown(fullText);
        matches = [];
        currentMatchIdx = -1;

        if (!q) {
            resultsDiv.style.display = "none";
            return;
        }

        // Highlight Text Nodes
        highlightSearchTerms(content, q);

        matches = content.querySelectorAll(".rag-highlight");

        if (matches.length > 0) {
            nextMatch();
            resultsDiv.style.display = "block";
            resultsDiv.innerHTML = `<div style='padding:10px;'>Found ${matches.length} matches. Use arrows to navigate.</div>`;
        } else {
            resultsDiv.style.display = "block";
            resultsDiv.innerHTML = `<div style='padding:10px; opacity:0.6;'>No matches found.</div>`;
        }
    }

    function nextMatch() {
        if (matches.length === 0) return;
        if (currentMatchIdx >= 0) matches[currentMatchIdx].classList.remove("active");
        currentMatchIdx = (currentMatchIdx + 1) % matches.length;
        const el = matches[currentMatchIdx];
        el.classList.add("active");
        el.scrollIntoView({ behavior: "smooth", block: "center" });
    }

    function prevMatch() {
        if (matches.length === 0) return;
        if (currentMatchIdx >= 0) matches[currentMatchIdx].classList.remove("active");
        currentMatchIdx = (currentMatchIdx - 1 + matches.length) % matches.length;
        const el = matches[currentMatchIdx];
        el.classList.add("active");
        el.scrollIntoView({ behavior: "smooth", block: "center" });
    }

    searchInput.onkeydown = (e) => {
        if (e.key === "Enter") performSearch();
    };

    downBtn.onclick = (e) => { e.stopPropagation(); nextMatch(); };
    upBtn.onclick = (e) => { e.stopPropagation(); prevMatch(); };
}

// =========================================
//  MARKDOWN PARSER & UTILS
// =========================================

function parseMarkdown(text) {
    if (!text) return "";

    // 1. Headers
    text = text.replace(/^### (.*$)/gm, '<h3>$1</h3>');
    text = text.replace(/^## (.*$)/gm, '<h2>$1</h2>');
    text = text.replace(/^# (.*$)/gm, '<h1>$1</h1>');
    
    // Line breaks for <br> elements used in manual header
    text = text.replace(/<br>/g, '<br/>');

    // 2. Bold & Italic
    text = text.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
    text = text.replace(/\*(.*?)\*/g, '<em>$1</em>');

    // 3. Lists
    // Split by lines to handle lists
    let lines = text.split('\n');
    let output = [];
    let inList = false;

    lines.forEach(line => {
        // Check for list item (starts with - or * followed by space)
        if (line.match(/^\s*[-*]\s+/)) {
            if (!inList) {
                output.push('<ul>');
                inList = true;
            }
            output.push(`<li>${line.replace(/^\s*[-*]\s+/, '')}</li>`);
        } else {
            if (inList) {
                output.push('</ul>');
                inList = false;
            }

            // Handle existing HTML (headers/br) or empty lines
            if (line.match(/^<h/) || line.match(/<br\/>/)) {
                output.push(line);
            } else if (line.trim() !== '') {
                // Paragraphs
                output.push(`<p>${line}</p>`);
            }
            // else: skip plain empty lines
        }
    });
    if (inList) output.push('</ul>');

    // Handle horizontal rule
    let finalOutput = output.join('');
    finalOutput = finalOutput.replace(/---/g, '<hr style="border: none; border-top: 1px solid var(--rag-border); margin: 20px 0;">');

    return finalOutput;
}

function highlightSearchTerms(root, term) {
    if (!term) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null, false);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);

    nodes.forEach(node => {
        const text = node.textContent;
        const regex = new RegExp(`(${term.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\$&')})`, 'gi');
        if (text.match(regex)) {
            const span = document.createElement('span');
            span.innerHTML = text.replace(regex, '<span class="rag-highlight">$1</span>');
            node.parentNode.replaceChild(span, node);
        }
    });
}

// =========================================
//  LAUNCHER (Modified to create new ChatWindow)
// =========================================

function createLauncher() {
    const launcher = document.createElement("div");
    launcher.className = "rag-launcher";
    launcher.title = "Open AION Chat";

    // Use Image Icon
    const iconImg = document.createElement("img");
    // Corrected path to use local file name
    iconImg.src = "AION-chatbot-icon.png"; 
    iconImg.style.width = "100%";
    iconImg.style.height = "100%";
    iconImg.style.borderRadius = "50%";
    iconImg.style.objectFit = "cover"; 
    iconImg.style.pointerEvents = "none"; 
    launcher.appendChild(iconImg);

    // Initial Position (Bottom Right)
    launcher.style.position = "fixed";
    launcher.style.bottom = "30px";
    launcher.style.right = "30px";
    launcher.style.zIndex = "99999";

    document.body.appendChild(launcher);

    // Click to open new chat
    let isDragging = false;

    launcher.onclick = (e) => {
        // Only launch if it wasn't a drag event
        if (isDragging) return; 
        
        // **NEW BEHAVIOR**: Launch new ChatWindow instance
        new ChatWindow();
    };

    // Make Draggable
    let pos1 = 0, pos2 = 0, pos3 = 0, pos4 = 0;
    launcher.onmousedown = dragMouseDown;

    function dragMouseDown(e) {
        e.preventDefault();
        isDragging = false;
        pos3 = e.clientX; pos4 = e.clientY;
        document.onmouseup = closeDragElement;
        document.onmousemove = elementDrag;
    }

    function elementDrag(e) {
        // Calculate distance moved
        const dx = e.clientX - pos3;
        const dy = e.clientY - pos4;
        
        // If movement is significant, mark as dragging
        if (Math.abs(dx) > 5 || Math.abs(dy) > 5) {
            isDragging = true;
        }

        e.preventDefault();
        pos1 = pos3 - e.clientX; pos2 = pos4 - e.clientY;
        pos3 = e.clientX; pos4 = e.clientY;
        launcher.style.top = (launcher.offsetTop - pos2) + "px";
        launcher.style.left = (launcher.offsetLeft - pos1) + "px";

        // Reset bottom/right to auto to allow free movement via top/left
        launcher.style.bottom = "auto";
        launcher.style.right = "auto";
    }

    function closeDragElement() {
        document.onmouseup = null;
        document.onmousemove = null;
    }
}

// Init
window.onload = () => {
    createLauncher();
};