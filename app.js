(() => {
  const STORAGE_KEY = 'notes_themes_v1';
  const AUTH_MODE_KEY = 'notes_auth_mode_v1';
  const LAST_USER_KEY = 'notes_last_user_v1';

  const TEXT_COLORS = [
    '#1d1d1f',
    '#6e6e73',
    '#b42318',
    '#1d4ed8',
    '#15803d',
    '#b58500'
  ];

  const HIGHLIGHT_COLORS = [
    '#fef08a',
    '#dcfce7',
    '#dbeafe',
    '#fce7f3',
    '#e5e7eb'
  ];

  const createId = () =>
    (typeof crypto !== 'undefined' && crypto.randomUUID)
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

  function escapeHtml(text) {
    return text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function sanitizeCssColor(value) {
    if (typeof value !== 'string') return '';
    const trimmed = value.trim().toLowerCase();
    if (
      trimmed === 'transparent' ||
      /^#[0-9a-f]{3,8}$/.test(trimmed) ||
      /^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(\s*,\s*(0|1|0?\.\d+))?\s*\)$/.test(trimmed)
    ) {
      return trimmed;
    }
    return '';
  }

  const ALLOWED_HTML_TAGS = new Set([
    'B', 'STRONG', 'I', 'EM', 'U', 'BR', 'DIV', 'P', 'SPAN', 'FONT', 'UL', 'LI'
  ]);
  const DROPPED_HTML_TAGS = new Set([
    'SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'SVG', 'MATH', 'NOSCRIPT', 'TEMPLATE', 'LINK', 'META'
  ]);

  function sanitizeNode(node, doc) {
    if (node.nodeType === Node.TEXT_NODE) {
      return doc.createTextNode(node.textContent || '');
    }
    if (node.nodeType !== Node.ELEMENT_NODE) {
      return null;
    }

    const tag = node.tagName.toUpperCase();
    if (DROPPED_HTML_TAGS.has(tag)) {
      return null;
    }

    if (!ALLOWED_HTML_TAGS.has(tag)) {
      const frag = doc.createDocumentFragment();
      for (const child of node.childNodes) {
        const cleanChild = sanitizeNode(child, doc);
        if (cleanChild) frag.appendChild(cleanChild);
      }
      return frag;
    }

    const cleanEl = doc.createElement(tag.toLowerCase());

    if (tag === 'UL') {
      const cls = node.getAttribute('class') || '';
      if (cls.includes('list-dash')) {
        cleanEl.className = 'list-dash';
      } else if (cls.includes('list-check')) {
        cleanEl.className = 'list-check';
      }
    }

    if (tag === 'LI' && node.hasAttribute('data-checked')) {
      cleanEl.dataset.checked = node.getAttribute('data-checked') === 'true' ? 'true' : 'false';
    }

    if (tag === 'FONT' && node.hasAttribute('color')) {
      const safeColor = sanitizeCssColor(node.getAttribute('color'));
      if (safeColor) cleanEl.setAttribute('color', safeColor);
    }

    if (node.style) {
      const safeColor = sanitizeCssColor(node.style.color);
      if (safeColor) cleanEl.style.color = safeColor;
      const safeBg = sanitizeCssColor(node.style.backgroundColor);
      if (safeBg) cleanEl.style.backgroundColor = safeBg;
    }

    for (const child of node.childNodes) {
      const cleanChild = sanitizeNode(child, doc);
      if (cleanChild) cleanEl.appendChild(cleanChild);
    }
    return cleanEl;
  }

  function sanitizeNoteHtml(html) {
    if (typeof html !== 'string' || !html) return '';
    const parser = new DOMParser();
    const parsed = parser.parseFromString(html, 'text/html');
    const outDoc = document.implementation.createHTMLDocument('');
    const container = outDoc.createElement('div');
    for (const child of parsed.body.childNodes) {
      const cleanChild = sanitizeNode(child, outDoc);
      if (cleanChild) container.appendChild(cleanChild);
    }
    return container.innerHTML;
  }

  function sanitizeNoteItem(rawNote) {
    if (!rawNote || typeof rawNote !== 'object') return null;
    const isTable = rawNote.type === 'table';
    if (isTable) {
      const rows = Array.isArray(rawNote.rows) && rawNote.rows.length > 0
        ? rawNote.rows.slice(0, 100).map((row) => {
            const cells = Array.isArray(row)
              ? row
              : (row && Array.isArray(row.cells) ? row.cells : ['']);
            return cells.slice(0, 30).map((cell) => String(cell ?? ''));
          })
        : [['', ''], ['', ''], ['', '']];
      return {
        id: typeof rawNote.id === 'string' && rawNote.id ? rawNote.id.slice(0, 128) : createId(),
        type: 'table',
        name: typeof rawNote.name === 'string' ? rawNote.name : '',
        rows,
        open: Boolean(rawNote.open)
      };
    }

    const isHtml = Boolean(rawNote.isHtml);
    const rawContent = typeof rawNote.content === 'string' ? rawNote.content : '';
    return {
      id: typeof rawNote.id === 'string' && rawNote.id ? rawNote.id.slice(0, 128) : createId(),
      type: 'note',
      name: typeof rawNote.name === 'string' ? rawNote.name : '',
      content: isHtml ? sanitizeNoteHtml(rawContent) : rawContent,
      isHtml,
      checked: Boolean(rawNote.checked),
      open: Boolean(rawNote.open)
    };
  }

  function sanitizeState(rawState) {
    const themes = Array.isArray(rawState?.themes)
      ? rawState.themes.slice(0, 200).map((t) => {
          if (!t || typeof t !== 'object') return null;
          const notes = Array.isArray(t.notes)
            ? t.notes.map(sanitizeNoteItem).filter(Boolean)
            : [];
          return {
            id: typeof t.id === 'string' && t.id ? t.id.slice(0, 128) : createId(),
            name: typeof t.name === 'string' ? t.name : '',
            sidebarOpen: t.sidebarOpen !== false,
            notes
          };
        }).filter(Boolean)
      : [];

    const selectedThemeId =
      typeof rawState?.selectedThemeId === 'string' &&
      themes.some((t) => t.id === rawState.selectedThemeId)
        ? rawState.selectedThemeId
        : (themes[0]?.id ?? null);

    return {
      selectedThemeId,
      themes,
      updatedAt: typeof rawState?.updatedAt === 'number' && rawState.updatedAt >= 0 ? rawState.updatedAt : 0
    };
  }

  function getEditorInitialHtml(note) {
    if (note.isHtml) {
      return sanitizeNoteHtml(note.content || '');
    }
    return escapeHtml(note.content || '').replace(/\r?\n/g, '<br>');
  }

  function loadState(storageKey = STORAGE_KEY) {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw !== null) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.themes)) {
          return sanitizeState(parsed);
        }
      }
    } catch {
      // Ignore corrupted storage and fall back to default state
    }

    const defaultThemeId = createId();
    return {
      selectedThemeId: defaultThemeId,
      updatedAt: 0,
      themes: [
        {
          id: defaultThemeId,
          name: 'Notes',
          sidebarOpen: true,
          notes: [
            {
              id: createId(),
              name: 'Note 1',
              content: '',
              isHtml: true,
              checked: false,
              open: false
            }
          ]
        }
      ]
    };
  }

  function readLastUser() {
    try {
      const raw = localStorage.getItem(LAST_USER_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && parsed.uid ? parsed : null;
    } catch {
      return null;
    }
  }

  function writeLastUser(user) {
    try {
      if (!user) {
        localStorage.removeItem(LAST_USER_KEY);
      } else {
        localStorage.setItem(
          LAST_USER_KEY,
          JSON.stringify({
            uid: user.uid,
            email: user.email || '',
            displayName: user.displayName || ''
          })
        );
      }
    } catch {
      // Ignore storage errors
    }
  }

  const fbCfg = window.FIREBASE_CONFIG;
  const hasFirebaseConfig = Boolean(
    fbCfg && fbCfg.apiKey && fbCfg.authDomain && fbCfg.projectId && window.location.protocol !== 'file:'
  );

  let currentUid = null;
  let currentUser = null;
  let cloudSync = null;
  let state = loadState(STORAGE_KEY);
  let pendingConfirmKey = null;
  let pendingConfirmTimer = null;
  let editingCollapsedNoteId = null;

  const authScreenEl = document.getElementById('auth-screen');
  const loginGoogleBtn = document.getElementById('login-google-btn');
  const loginGuestBtn = document.getElementById('login-guest-btn');
  const authErrorEl = document.getElementById('auth-error');
  const appEl = document.getElementById('app');
  const mainEl = document.getElementById('main');
  const sidebarAccountEl = document.getElementById('sidebar-account');
  const overviewEl = document.getElementById('theme-overview');
  const workspaceEl = document.getElementById('theme-workspace');
  const addThemeBtn = document.getElementById('add-theme-btn');
  const mobileBackBtn = document.getElementById('mobile-back-btn');

  const measureSpan = document.createElement('span');
  measureSpan.className = 'measure-span';
  document.body.appendChild(measureSpan);

  function resizeNameInput(input) {
    measureSpan.textContent = input.value || input.placeholder || '';
    input.style.width = `${Math.max(72, measureSpan.offsetWidth + 10)}px`;
  }

  function getActiveStorageKey() {
    return currentUid ? `${STORAGE_KEY}_${currentUid}` : STORAGE_KEY;
  }

  function saveState(skipCloud = false) {
    if (!skipCloud) {
      state.updatedAt = Date.now();
    }
    try {
      localStorage.setItem(getActiveStorageKey(), JSON.stringify(state));
    } catch {
      // Ignore storage quota errors
    }
    if (!skipCloud && cloudSync) {
      cloudSync.pushState(state);
    }
  }

  function getSelectedTheme() {
    return state.themes.find((t) => t.id === state.selectedThemeId) || null;
  }

  function clearConfirm() {
    pendingConfirmKey = null;
    if (pendingConfirmTimer) {
      clearTimeout(pendingConfirmTimer);
      pendingConfirmTimer = null;
    }
  }

  function requestTwoStepConfirm(key, btnEl, onConfirmed) {
    if (pendingConfirmKey === key) {
      clearConfirm();
      onConfirmed();
      return;
    }

    clearConfirm();
    pendingConfirmKey = key;
    btnEl.textContent = 'Confirmer';
    btnEl.classList.add('is-confirming');

    pendingConfirmTimer = setTimeout(() => {
      pendingConfirmKey = null;
      pendingConfirmTimer = null;
      if (btnEl.isConnected) {
        btnEl.textContent = 'Supprimer';
        btnEl.classList.remove('is-confirming');
      }
    }, 3000);
  }

  function getClosestUl(editor) {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return null;
    let node = sel.anchorNode;
    if (node === editor) {
      const child = editor.childNodes[sel.anchorOffset] || editor.childNodes[sel.anchorOffset - 1];
      if (child && child.nodeType === Node.ELEMENT_NODE) {
        return child.tagName === 'UL' ? child : child.querySelector?.('ul') || null;
      }
      return null;
    }
    while (node && node !== editor) {
      if (node.nodeType === Node.ELEMENT_NODE && node.tagName === 'UL') {
        return node;
      }
      node = node.parentNode;
    }
    return null;
  }

  function tryAutoConvertList(editor) {
    if (getClosestUl(editor)) return false;
    const sel = window.getSelection();
    if (!sel || !sel.isCollapsed || sel.rangeCount === 0) return false;
    const caretRange = sel.getRangeAt(0);
    if (!editor.contains(caretRange.startContainer)) return false;

    let block = caretRange.startContainer;
    if (block.nodeType === Node.TEXT_NODE) {
      block = block.parentNode;
    }
    while (block && block !== editor && block.tagName !== 'DIV' && block.tagName !== 'P') {
      block = block.parentNode;
    }
    if (!block) block = editor;

    const lineRange = document.createRange();
    lineRange.setStart(block, 0);
    lineRange.setEnd(caretRange.startContainer, caretRange.startOffset);

    const brs = block.querySelectorAll('br');
    for (let i = brs.length - 1; i >= 0; i--) {
      const br = brs[i];
      if (br.compareDocumentPosition(caretRange.startContainer) & Node.DOCUMENT_POSITION_FOLLOWING) {
        lineRange.setStartAfter(br);
        break;
      }
    }

    const lineText = lineRange
      .toString()
      .replace(/\u200B/g, '')
      .replace(/\u00A0/g, ' ');

    let listKind = null;
    if (lineText === '- ' || lineText === '– ') {
      listKind = 'dash';
    } else if (lineText === '* ') {
      listKind = 'bullet';
    } else if (lineText === '[] ' || lineText === '[ ] ') {
      listKind = 'check';
    }
    if (!listKind) return false;

    lineRange.deleteContents();

    const ul = document.createElement('ul');
    const li = document.createElement('li');
    if (listKind === 'dash') {
      ul.classList.add('list-dash');
    } else if (listKind === 'check') {
      ul.classList.add('list-check');
      li.dataset.checked = 'false';
    }
    li.appendChild(document.createElement('br'));
    ul.appendChild(li);

    if (block !== editor && block.textContent.replace(/\u200B/g, '') === '') {
      block.replaceWith(ul);
    } else {
      lineRange.insertNode(ul);
    }

    const nextRange = document.createRange();
    nextRange.setStart(li, 0);
    nextRange.collapse(true);
    sel.removeAllRanges();
    sel.addRange(nextRange);
    return true;
  }

  function renderSidebar() {
    overviewEl.innerHTML = '';

    for (const theme of state.themes) {
      const isExpanded = theme.sidebarOpen !== false;
      const group = document.createElement('div');
      group.className = 'overview-theme-group';
      if (isExpanded) {
        group.classList.add('is-expanded');
      }

      const row = document.createElement('div');
      row.className = 'overview-theme-row';
      if (theme.id === state.selectedThemeId) {
        row.classList.add('is-selected');
      }

      const themeBtn = document.createElement('button');
      themeBtn.type = 'button';
      themeBtn.className = 'overview-theme-btn';
      themeBtn.dataset.overviewThemeId = theme.id;
      themeBtn.textContent = theme.name.trim() || 'Sans titre';
      themeBtn.addEventListener('click', () => {
        clearConfirm();
        appEl.scrollLeft = 0;
        appEl.scrollTop = 0;
        const isMobile = window.innerWidth <= 720;
        if (!isMobile && state.selectedThemeId === theme.id && theme.notes.length > 0) {
          theme.sidebarOpen = !(theme.sidebarOpen !== false);
          saveState();
          renderSidebar();
          return;
        }
        state.selectedThemeId = theme.id;
        saveState();
        appEl.classList.add('mobile-detail');
        renderAll();
        mainEl.scrollTop = 0;
      });
      row.appendChild(themeBtn);

      let notesWrap = null;
      if (theme.notes.length > 0) {
        const toggleBtn = document.createElement('button');
        toggleBtn.type = 'button';
        toggleBtn.className = 'overview-toggle-btn';
        toggleBtn.setAttribute('aria-expanded', String(isExpanded));
        toggleBtn.textContent = isExpanded ? '−' : '+';
        toggleBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          clearConfirm();
          const nextExpanded = !(theme.sidebarOpen !== false);
          theme.sidebarOpen = nextExpanded;
          saveState();
          group.classList.toggle('is-expanded', nextExpanded);
          toggleBtn.setAttribute('aria-expanded', String(nextExpanded));
          toggleBtn.textContent = nextExpanded ? '−' : '+';
          if (notesWrap) {
            notesWrap.inert = !nextExpanded;
          }
        });
        row.appendChild(toggleBtn);
      }

      group.appendChild(row);

      if (theme.notes.length > 0) {
        notesWrap = document.createElement('div');
        notesWrap.className = 'overview-notes-wrap';
        if (!isExpanded) {
          notesWrap.inert = true;
        }

        const notesInner = document.createElement('div');
        notesInner.className = 'overview-notes-inner';

        const notesList = document.createElement('div');
        notesList.className = 'overview-notes-list';

        for (const note of theme.notes) {
          const noteBtn = document.createElement('button');
          noteBtn.type = 'button';
          noteBtn.className = 'overview-note-btn';
          if (theme.id === state.selectedThemeId && note.open) {
            noteBtn.classList.add('is-open');
          }
          if (note.checked) {
            noteBtn.classList.add('is-checked');
          }
          noteBtn.dataset.overviewNoteId = note.id;
          noteBtn.textContent = note.name.trim() || 'Sans titre';
          noteBtn.addEventListener('click', () => {
            clearConfirm();
            appEl.scrollLeft = 0;
            appEl.scrollTop = 0;
            state.selectedThemeId = theme.id;
            note.open = true;
            saveState();
            appEl.classList.add('mobile-detail');
            renderAll();
            const cardEl = workspaceEl.querySelector(`[data-note-id="${note.id}"]`);
            if (cardEl && mainEl) {
              const delay = window.innerWidth <= 720 ? 220 : 0;
              setTimeout(() => {
                appEl.scrollLeft = 0;
                const top = Math.max(0, cardEl.offsetTop - 64);
                mainEl.scrollTo({ top, behavior: 'smooth' });
              }, delay);
            }
          });
          notesList.appendChild(noteBtn);
        }

        notesInner.appendChild(notesList);
        notesWrap.appendChild(notesInner);
        group.appendChild(notesWrap);
      }

      overviewEl.appendChild(group);
    }
  }

  function buildNoteBody(note, body) {
    const editor = document.createElement('div');
    editor.className = 'onglet-editor';
    editor.contentEditable = 'true';
    editor.innerHTML = getEditorInitialHtml(note);

    let savedRange = null;
    let openPalette = null; // 'text' | 'highlight' | null
    let justPressedEnter = false;

    function captureSelection() {
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) return;
      const range = sel.getRangeAt(0);
      if (editor.contains(range.commonAncestorContainer)) {
        savedRange = range.cloneRange();
      }
    }

    function restoreSelection() {
      editor.focus();
      if (!savedRange) return;
      const sel = window.getSelection();
      if (!sel) return;
      sel.removeAllRanges();
      sel.addRange(savedRange);
    }

    function syncEditorToNote() {
      note.content = sanitizeNoteHtml(editor.innerHTML);
      note.isHtml = true;
      saveState();
    }

    const formatBarWrap = document.createElement('div');
    formatBarWrap.className = 'format-bar-wrap';

    const formatBar = document.createElement('div');
    formatBar.className = 'format-bar';

    const paletteRow = document.createElement('div');
    paletteRow.className = 'color-palette';
    paletteRow.hidden = true;

    function createFmtButton(text, extraClass, onAction) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `fmt-btn ${extraClass}`.trim();
      btn.textContent = text;
      btn.addEventListener('mousedown', (e) => {
        e.preventDefault();
        captureSelection();
        onAction();
      });
      return btn;
    }

    const boldBtn = createFmtButton('G', 'fmt-bold', () => {
      restoreSelection();
      document.execCommand('bold');
      syncEditorToNote();
      updateActiveStates();
    });

    const italicBtn = createFmtButton('I', 'fmt-italic', () => {
      restoreSelection();
      document.execCommand('italic');
      syncEditorToNote();
      updateActiveStates();
    });

    const underlineBtn = createFmtButton('S', 'fmt-underline', () => {
      restoreSelection();
      document.execCommand('underline');
      syncEditorToNote();
      updateActiveStates();
    });

    function getUlKind(ul) {
      if (!ul) return null;
      if (ul.classList.contains('list-dash')) return 'dash';
      if (ul.classList.contains('list-check')) return 'check';
      return 'bullet';
    }

    function applyUlKind(ul, kind) {
      ul.classList.toggle('list-dash', kind === 'dash');
      ul.classList.toggle('list-check', kind === 'check');
      for (const child of ul.children) {
        if (child.tagName === 'LI') {
          if (kind === 'check') {
            if (!child.dataset.checked) {
              child.dataset.checked = 'false';
            }
          } else {
            delete child.dataset.checked;
          }
        }
      }
    }

    function toggleList(kind) {
      restoreSelection();
      const currentUl = getClosestUl(editor);
      if (currentUl) {
        const currentKind = getUlKind(currentUl);
        if (currentKind !== kind) {
          applyUlKind(currentUl, kind);
          syncEditorToNote();
          updateActiveStates();
          return;
        }
      }
      document.execCommand('insertUnorderedList');
      const nextUl = getClosestUl(editor);
      if (nextUl) {
        applyUlKind(nextUl, kind);
        const sel = window.getSelection();
        if (sel && sel.anchorNode === editor) {
          const firstLi = nextUl.querySelector('li');
          if (firstLi) {
            const range = document.createRange();
            range.setStart(firstLi, 0);
            range.collapse(true);
            sel.removeAllRanges();
            sel.addRange(range);
          }
        }
      }
      syncEditorToNote();
      updateActiveStates();
    }

    const bulletBtn = createFmtButton('•', '', () => toggleList('bullet'));
    const dashBtn = createFmtButton('–', '', () => toggleList('dash'));
    const checkListBtn = createFmtButton('✓', '', () => toggleList('check'));

    function renderPalette() {
      paletteRow.innerHTML = '';
      if (!openPalette) {
        paletteRow.hidden = true;
        return;
      }

      paletteRow.hidden = false;
      const colors = openPalette === 'text' ? TEXT_COLORS : HIGHLIGHT_COLORS;

      for (const color of colors) {
        const swatch = document.createElement('button');
        swatch.type = 'button';
        swatch.className = 'color-swatch';
        swatch.style.backgroundColor = color;
        swatch.addEventListener('mousedown', (e) => {
          e.preventDefault();
          restoreSelection();
          if (openPalette === 'text') {
            document.execCommand('foreColor', false, color);
          } else {
            document.execCommand('hiliteColor', false, color);
          }
          syncEditorToNote();
          openPalette = null;
          renderPalette();
          updateActiveStates();
        });
        paletteRow.appendChild(swatch);
      }

      if (openPalette === 'highlight') {
        const resetBtn = document.createElement('button');
        resetBtn.type = 'button';
        resetBtn.className = 'color-reset';
        resetBtn.textContent = 'Aucun';
        resetBtn.addEventListener('mousedown', (e) => {
          e.preventDefault();
          restoreSelection();
          document.execCommand('hiliteColor', false, 'transparent');
          syncEditorToNote();
          openPalette = null;
          renderPalette();
          updateActiveStates();
        });
        paletteRow.appendChild(resetBtn);
      }
    }

    const textColorBtn = createFmtButton('Couleur', '', () => {
      openPalette = openPalette === 'text' ? null : 'text';
      renderPalette();
      updateActiveStates();
    });

    const highlightBtn = createFmtButton('Surligner', '', () => {
      openPalette = openPalette === 'highlight' ? null : 'highlight';
      renderPalette();
      updateActiveStates();
    });

    function updateActiveStates() {
      const inEditor =
        document.activeElement === editor ||
        (window.getSelection()?.anchorNode && editor.contains(window.getSelection().anchorNode));

      if (inEditor) {
        boldBtn.classList.toggle('is-active', document.queryCommandState('bold'));
        italicBtn.classList.toggle('is-active', document.queryCommandState('italic'));
        underlineBtn.classList.toggle('is-active', document.queryCommandState('underline'));

        const kind = getUlKind(getClosestUl(editor));
        bulletBtn.classList.toggle('is-active', kind === 'bullet');
        dashBtn.classList.toggle('is-active', kind === 'dash');
        checkListBtn.classList.toggle('is-active', kind === 'check');
      } else {
        boldBtn.classList.remove('is-active');
        italicBtn.classList.remove('is-active');
        underlineBtn.classList.remove('is-active');
        bulletBtn.classList.remove('is-active');
        dashBtn.classList.remove('is-active');
        checkListBtn.classList.remove('is-active');
      }

      textColorBtn.classList.toggle('is-active', openPalette === 'text');
      highlightBtn.classList.toggle('is-active', openPalette === 'highlight');
    }

    const sep1 = document.createElement('span');
    sep1.className = 'fmt-sep';
    const sep2 = document.createElement('span');
    sep2.className = 'fmt-sep';

    formatBar.appendChild(boldBtn);
    formatBar.appendChild(italicBtn);
    formatBar.appendChild(underlineBtn);
    formatBar.appendChild(sep1);
    formatBar.appendChild(bulletBtn);
    formatBar.appendChild(dashBtn);
    formatBar.appendChild(checkListBtn);
    formatBar.appendChild(sep2);
    formatBar.appendChild(textColorBtn);
    formatBar.appendChild(highlightBtn);

    formatBarWrap.appendChild(formatBar);
    formatBarWrap.appendChild(paletteRow);

    editor.addEventListener('mousedown', (e) => {
      const li = e.target?.closest?.('ul.list-check > li');
      if (!li || !editor.contains(li)) return;
      const rect = li.getBoundingClientRect();
      if (e.clientX >= rect.left && e.clientX <= rect.left + 26) {
        e.preventDefault();
        li.dataset.checked = li.dataset.checked === 'true' ? 'false' : 'true';
        syncEditorToNote();
      }
    });

    editor.addEventListener('input', () => {
      if (justPressedEnter) {
        justPressedEnter = false;
        const sel = window.getSelection();
        const anchorEl = sel?.anchorNode?.nodeType === Node.ELEMENT_NODE
          ? sel.anchorNode
          : sel?.anchorNode?.parentElement;
        const newLi = anchorEl?.closest?.('ul.list-check > li');
        if (newLi && newLi.textContent.replace(/[\u200B\u00A0]/g, '').trim() === '') {
          newLi.dataset.checked = 'false';
        }
      }
      tryAutoConvertList(editor);
      syncEditorToNote();
      captureSelection();
      updateActiveStates();
    });

    editor.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        justPressedEnter = true;
      } else {
        justPressedEnter = false;
      }

      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const key = e.key.toLowerCase();
        if (key === 'g' || key === 'b') {
          e.preventDefault();
          document.execCommand('bold');
          syncEditorToNote();
          updateActiveStates();
          return;
        }
        if (key === 'i') {
          e.preventDefault();
          document.execCommand('italic');
          syncEditorToNote();
          updateActiveStates();
          return;
        }
        if (key === 'u' || key === 's') {
          e.preventDefault();
          document.execCommand('underline');
          syncEditorToNote();
          updateActiveStates();
        }
      }
    });

    editor.addEventListener('mouseup', () => {
      captureSelection();
      updateActiveStates();
    });

    editor.addEventListener('keyup', () => {
      captureSelection();
      updateActiveStates();
    });

    editor.addEventListener('focus', () => {
      updateActiveStates();
    });

    editor.__onSelectionChange = () => {
      captureSelection();
      updateActiveStates();
    };

    editor.addEventListener('paste', (e) => {
      e.preventDefault();
      const text = e.clipboardData?.getData('text/plain') || '';
      document.execCommand('insertText', false, text);
      syncEditorToNote();
    });

    body.appendChild(formatBarWrap);
    body.appendChild(editor);

    return {
      focusFirst() {
        editor.focus();
      },
      resetTransient() {
        openPalette = null;
        renderPalette();
      }
    };
  }

  function buildTableBody(item, body) {
    if (!Array.isArray(item.rows) || item.rows.length === 0) {
      item.rows = [['', ''], ['', ''], ['', '']];
    }

    let activeRow = 0;
    let activeCol = 0;

    const controls = document.createElement('div');
    controls.className = 'table-controls';

    const scrollWrap = document.createElement('div');
    scrollWrap.className = 'table-scroll';

    const table = document.createElement('table');
    table.className = 'note-table';

    function renderGrid(focusRow = null, focusCol = null) {
      table.innerHTML = '';

      item.rows.forEach((rowVals, r) => {
        const tr = document.createElement('tr');
        rowVals.forEach((cellVal, c) => {
          const td = document.createElement('td');
          const cell = document.createElement('div');
          cell.className = 'table-cell';
          cell.contentEditable = 'true';
          cell.textContent = cellVal || '';

          cell.addEventListener('focus', () => {
            activeRow = r;
            activeCol = c;
          });

          cell.addEventListener('input', () => {
            item.rows[r][c] = cell.innerText;
            saveState();
          });

          cell.addEventListener('paste', (e) => {
            e.preventDefault();
            const text = e.clipboardData?.getData('text/plain') || '';
            document.execCommand('insertText', false, text);
            item.rows[r][c] = cell.innerText;
            saveState();
          });

          td.appendChild(cell);
          tr.appendChild(td);
        });
        table.appendChild(tr);
      });

      if (focusRow !== null && focusCol !== null) {
        const target = table.rows[focusRow]?.cells[focusCol]?.querySelector('.table-cell');
        if (target) {
          target.focus();
        }
      }
    }

    function addTableAction(label, onAction) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn-subtle';
      btn.textContent = label;
      btn.addEventListener('mousedown', (e) => {
        e.preventDefault();
        onAction();
      });
      controls.appendChild(btn);
    }

    addTableAction('+ Ligne', () => {
      const cols = item.rows[0]?.length || 2;
      item.rows.push(Array(cols).fill(''));
      saveState();
      renderGrid(item.rows.length - 1, Math.min(activeCol, cols - 1));
    });

    addTableAction('+ Colonne', () => {
      for (const row of item.rows) {
        row.push('');
      }
      saveState();
      renderGrid(Math.min(activeRow, item.rows.length - 1), item.rows[0].length - 1);
    });

    addTableAction('− Ligne', () => {
      if (item.rows.length <= 1) return;
      const idx = Math.min(activeRow, item.rows.length - 1);
      item.rows.splice(idx, 1);
      saveState();
      renderGrid(Math.min(idx, item.rows.length - 1), Math.min(activeCol, item.rows[0].length - 1));
    });

    addTableAction('− Colonne', () => {
      if ((item.rows[0]?.length || 0) <= 1) return;
      const idx = Math.min(activeCol, item.rows[0].length - 1);
      for (const row of item.rows) {
        row.splice(idx, 1);
      }
      saveState();
      renderGrid(Math.min(activeRow, item.rows.length - 1), Math.min(idx, item.rows[0].length - 1));
    });

    scrollWrap.appendChild(table);
    body.appendChild(controls);
    body.appendChild(scrollWrap);
    renderGrid();

    return {
      focusFirst() {
        const first = table.querySelector('.table-cell');
        if (first) first.focus();
      },
      resetTransient() {}
    };
  }

  function buildOngletCard(theme, note) {
    const isTable = note.type === 'table';
    const card = document.createElement('div');
    card.className = 'onglet-card';
    card.dataset.noteId = note.id;
    if (note.open) {
      card.classList.add('is-open');
    }
    if (!isTable && note.checked) {
      card.classList.add('is-checked');
    }

    const head = document.createElement('div');
    head.className = 'onglet-head';

    let checkInput = null;
    if (!isTable) {
      checkInput = document.createElement('input');
      checkInput.type = 'checkbox';
      checkInput.className = 'onglet-check';
      checkInput.checked = Boolean(note.checked);
      checkInput.setAttribute('aria-label', 'Cocher la note');
      checkInput.addEventListener('click', (e) => {
        e.stopPropagation();
      });
      checkInput.addEventListener('change', () => {
        note.checked = checkInput.checked;
        saveState();
        card.classList.toggle('is-checked', note.checked);
        const sidebarNoteBtn = overviewEl.querySelector(`[data-overview-note-id="${note.id}"]`);
        if (sidebarNoteBtn) {
          sidebarNoteBtn.classList.toggle('is-checked', note.checked);
        }
      });
    }

    const titleWrap = document.createElement('div');
    titleWrap.className = 'onglet-head-title-wrap';

    const collapseWrap = document.createElement('div');
    collapseWrap.className = 'onglet-collapse-wrap';
    if (!note.open) {
      collapseWrap.inert = true;
    }

    const collapseInner = document.createElement('div');
    collapseInner.className = 'onglet-collapse-inner';

    const body = document.createElement('div');
    body.className = 'onglet-body';

    const bodyController = isTable ? buildTableBody(note, body) : buildNoteBody(note, body);

    collapseInner.appendChild(body);
    collapseWrap.appendChild(collapseInner);

    function setOpenState(nextOpen) {
      clearConfirm();
      editingCollapsedNoteId = null;
      note.open = nextOpen;
      if (!nextOpen) {
        bodyController.resetTransient();
      }
      saveState();
      syncCardHead();
      collapseWrap.inert = !nextOpen;
      card.classList.toggle('is-open', nextOpen);
      const sidebarNoteBtn = overviewEl.querySelector(`[data-overview-note-id="${note.id}"]`);
      if (sidebarNoteBtn) {
        sidebarNoteBtn.classList.toggle('is-open', nextOpen);
      }
    }

    function syncCardHead() {
      head.innerHTML = '';
      titleWrap.innerHTML = '';
      if (checkInput) {
        head.appendChild(checkInput);
      }

      const isNamingCollapsed = !note.open && editingCollapsedNoteId === note.id;

      if (!note.open && !isNamingCollapsed) {
        const label = document.createElement('div');
        label.className = 'onglet-name-label';
        label.textContent = note.name.trim() || 'Sans titre';
        titleWrap.appendChild(label);
        head.appendChild(titleWrap);
        return;
      }

      const nameInput = document.createElement('input');
      nameInput.type = 'text';
      nameInput.className = 'onglet-name-input';
      nameInput.placeholder = isTable ? 'Nom du tableau' : 'Nom de la note';
      nameInput.value = note.name;
      resizeNameInput(nameInput);

      nameInput.addEventListener('click', (e) => {
        e.stopPropagation();
      });

      nameInput.addEventListener('input', () => {
        note.name = nameInput.value;
        resizeNameInput(nameInput);
        saveState();
        const sidebarNoteBtn = overviewEl.querySelector(`[data-overview-note-id="${note.id}"]`);
        if (sidebarNoteBtn) {
          sidebarNoteBtn.textContent = note.name.trim() || 'Sans titre';
        }
      });

      nameInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          if (isNamingCollapsed) {
            editingCollapsedNoteId = null;
            saveState();
            syncCardHead();
          } else {
            bodyController.focusFirst();
          }
        }
      });

      nameInput.addEventListener('blur', () => {
        if (isNamingCollapsed && editingCollapsedNoteId === note.id) {
          editingCollapsedNoteId = null;
          saveState();
          syncCardHead();
        }
      });

      titleWrap.appendChild(nameInput);
      head.appendChild(titleWrap);

      if (isNamingCollapsed) {
        return;
      }

      const actions = document.createElement('div');
      actions.className = 'onglet-head-actions';

      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'btn-subtle';
      closeBtn.textContent = 'Fermer';
      closeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        setOpenState(false);
      });

      const deleteBtn = document.createElement('button');
      deleteBtn.type = 'button';
      deleteBtn.className = 'btn-subtle btn-danger-text';
      deleteBtn.textContent = 'Supprimer';
      deleteBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        requestTwoStepConfirm(`note:${note.id}`, deleteBtn, () => {
          theme.notes = theme.notes.filter((n) => n.id !== note.id);
          saveState();
          renderAll();
        });
      });

      actions.appendChild(closeBtn);
      actions.appendChild(deleteBtn);
      head.appendChild(actions);
    }

    head.addEventListener('click', () => {
      setOpenState(!note.open);
    });

    syncCardHead();
    card.appendChild(head);
    card.appendChild(collapseWrap);

    return card;
  }

  function renderWorkspace() {
    workspaceEl.innerHTML = '';
    const theme = getSelectedTheme();
    if (!theme) return;

    const header = document.createElement('div');
    header.className = 'theme-header';

    const titleInput = document.createElement('input');
    titleInput.type = 'text';
    titleInput.className = 'theme-title-input';
    titleInput.placeholder = 'Nom du thème';
    titleInput.value = theme.name;
    titleInput.addEventListener('input', () => {
      theme.name = titleInput.value;
      saveState();
      const sidebarThemeBtn = overviewEl.querySelector(`[data-overview-theme-id="${theme.id}"]`);
      if (sidebarThemeBtn) {
        sidebarThemeBtn.textContent = theme.name.trim() || 'Sans titre';
      }
    });
    titleInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        titleInput.blur();
      }
    });

    const actions = document.createElement('div');
    actions.className = 'theme-actions';

    const addOngletBtn = document.createElement('button');
    addOngletBtn.type = 'button';
    addOngletBtn.className = 'btn-minimal';
    addOngletBtn.textContent = '+ Onglet';
    addOngletBtn.addEventListener('click', () => {
      clearConfirm();
      const newNote = {
        id: createId(),
        type: 'note',
        name: '',
        content: '',
        isHtml: true,
        checked: false,
        open: false
      };
      editingCollapsedNoteId = newNote.id;
      theme.sidebarOpen = true;
      theme.notes.push(newNote);
      saveState();
      renderAll();
      const nameInput = workspaceEl.querySelector(`[data-note-id="${newNote.id}"] .onglet-name-input`);
      if (nameInput) {
        nameInput.focus();
      }
    });

    const addTableBtn = document.createElement('button');
    addTableBtn.type = 'button';
    addTableBtn.className = 'btn-minimal';
    addTableBtn.textContent = '+ Tableau';
    addTableBtn.addEventListener('click', () => {
      clearConfirm();
      const newTable = {
        id: createId(),
        type: 'table',
        name: '',
        rows: [
          ['', ''],
          ['', ''],
          ['', '']
        ],
        open: false
      };
      editingCollapsedNoteId = newTable.id;
      theme.sidebarOpen = true;
      theme.notes.push(newTable);
      saveState();
      renderAll();
      const nameInput = workspaceEl.querySelector(`[data-note-id="${newTable.id}"] .onglet-name-input`);
      if (nameInput) {
        nameInput.focus();
      }
    });

    const deleteThemeBtn = document.createElement('button');
    deleteThemeBtn.type = 'button';
    deleteThemeBtn.className = 'btn-subtle btn-danger-text';
    deleteThemeBtn.textContent = 'Supprimer';
    deleteThemeBtn.addEventListener('click', () => {
      requestTwoStepConfirm(`theme:${theme.id}`, deleteThemeBtn, () => {
        const idx = state.themes.findIndex((t) => t.id === theme.id);
        state.themes.splice(idx, 1);
        state.selectedThemeId = state.themes[idx]?.id ?? state.themes[idx - 1]?.id ?? null;
        saveState();
        if (!state.selectedThemeId) {
          appEl.classList.remove('mobile-detail');
        }
        renderAll();
      });
    });

    actions.appendChild(addOngletBtn);
    actions.appendChild(addTableBtn);
    actions.appendChild(deleteThemeBtn);
    header.appendChild(titleInput);
    header.appendChild(actions);

    const ongletsList = document.createElement('div');
    ongletsList.className = 'onglets-list';

    for (const note of theme.notes) {
      ongletsList.appendChild(buildOngletCard(theme, note));
    }

    workspaceEl.appendChild(header);
    workspaceEl.appendChild(ongletsList);
  }

  function renderAll() {
    renderSidebar();
    renderWorkspace();
  }

  addThemeBtn.addEventListener('click', () => {
    clearConfirm();
    const newTheme = {
      id: createId(),
      name: '',
      sidebarOpen: true,
      notes: []
    };
    state.themes.push(newTheme);
    state.selectedThemeId = newTheme.id;
    saveState();
    appEl.classList.add('mobile-detail');
    renderAll();
    const titleInput = workspaceEl.querySelector('.theme-title-input');
    if (titleInput) {
      titleInput.focus();
    }
  });

  mobileBackBtn.addEventListener('click', () => {
    clearConfirm();
    appEl.scrollLeft = 0;
    appEl.classList.remove('mobile-detail');
  });

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's') {
      e.preventDefault();
    }
  });

  document.addEventListener('selectionchange', () => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const node = sel.anchorNode;
    const el = node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;
    const editorEl = el?.closest?.('.onglet-editor');
    if (editorEl && typeof editorEl.__onSelectionChange === 'function') {
      editorEl.__onSelectionChange();
    }
  });

  window.addEventListener('resize', () => {
    for (const input of workspaceEl.querySelectorAll('.onglet-name-input')) {
      resizeNameInput(input);
    }
  });

  if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(() => {});
    });
  }

  function showAuthScreen(errorMessage = '') {
    appEl.hidden = true;
    authScreenEl.hidden = false;
    if (errorMessage) {
      authErrorEl.textContent = errorMessage;
      authErrorEl.hidden = false;
    } else {
      authErrorEl.textContent = '';
      authErrorEl.hidden = true;
    }
  }

  function showAppScreen() {
    authScreenEl.hidden = true;
    appEl.hidden = false;
    appEl.scrollLeft = 0;
    authErrorEl.hidden = true;
  }

  function triggerGoogleSignIn(selectAccount = false) {
    if (!cloudSync) {
      showAuthScreen('Connexion Google en cours de chargement ou indisponible hors ligne.');
      return;
    }
    authErrorEl.hidden = true;
    cloudSync.signIn({ selectAccount }).catch((err) => {
      console.error('Sign in error:', err);
      const code = err?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return;
      }
      if (code === 'auth/popup-blocked') {
        showAuthScreen('Pop-up bloqué : autorisez les fenêtres pop-up pour vous connecter avec Google.');
      } else if (code === 'auth/unauthorized-domain') {
        showAuthScreen('Domaine non autorisé dans Firebase Authentication.');
      } else if (code === 'auth/permission-denied-on-the-service' || code.startsWith('auth/requests-from-referer-')) {
        showAuthScreen('Clé API bloquée dans Google Cloud (vérifiez les API et Sites Web autorisés).');
      } else if (code === 'auth/api-key-not-valid') {
        showAuthScreen('Clé API Firebase invalide.');
      } else if (code === 'auth/network-request-failed') {
        showAuthScreen('Connexion réseau requise pour se connecter à Google.');
      } else {
        showAuthScreen(code ? `Impossible de se connecter à Google (${code}).` : 'Impossible de se connecter à Google.');
      }
    });
  }

  function renderAccountBar() {
    if (!sidebarAccountEl) return;
    sidebarAccountEl.innerHTML = '';

    const status = document.createElement('div');
    status.className = 'account-status';

    const actions = document.createElement('div');
    actions.className = 'account-actions';

    if (currentUser) {
      const providerSpan = document.createElement('span');
      providerSpan.className = 'account-provider';
      providerSpan.textContent = 'Google';

      const identity = currentUser.email || currentUser.displayName || '';
      status.appendChild(providerSpan);
      if (identity) {
        status.appendChild(document.createTextNode(` · ${identity}`));
      }

      const switchBtn = document.createElement('button');
      switchBtn.type = 'button';
      switchBtn.className = 'account-action-btn';
      switchBtn.textContent = 'Changer de compte';
      switchBtn.addEventListener('click', () => {
        triggerGoogleSignIn(true);
      });

      const logoutBtn = document.createElement('button');
      logoutBtn.type = 'button';
      logoutBtn.className = 'account-action-btn';
      logoutBtn.textContent = 'Déconnexion';
      logoutBtn.addEventListener('click', () => {
        localStorage.removeItem(AUTH_MODE_KEY);
        writeLastUser(null);
        currentUser = null;
        currentUid = null;
        if (cloudSync) {
          cloudSync.signOutUser().catch((err) => console.error('Sign out error:', err));
        }
        state = loadState(STORAGE_KEY);
        showAuthScreen();
      });

      actions.appendChild(switchBtn);
      actions.appendChild(logoutBtn);
    } else {
      status.textContent = 'Invité';

      if (hasFirebaseConfig) {
        const loginBtn = document.createElement('button');
        loginBtn.type = 'button';
        loginBtn.className = 'account-action-btn';
        loginBtn.textContent = 'Connexion Google';
        loginBtn.addEventListener('click', () => {
          triggerGoogleSignIn(false);
        });
        actions.appendChild(loginBtn);
      }
    }

    sidebarAccountEl.appendChild(status);
    if (actions.children.length > 0) {
      sidebarAccountEl.appendChild(actions);
    }
  }

  loginGuestBtn?.addEventListener('click', () => {
    localStorage.setItem(AUTH_MODE_KEY, 'guest');
    currentUser = null;
    currentUid = null;
    state = loadState(STORAGE_KEY);
    showAppScreen();
    renderAccountBar();
    renderAll();
  });

  loginGoogleBtn?.addEventListener('click', () => {
    triggerGoogleSignIn(false);
  });

  const savedAuthMode = localStorage.getItem(AUTH_MODE_KEY);
  const savedLastUser = readLastUser();

  if (savedAuthMode === 'google' && savedLastUser && hasFirebaseConfig) {
    currentUser = savedLastUser;
    currentUid = savedLastUser.uid;
    state = loadState(getActiveStorageKey());
    showAppScreen();
    renderAccountBar();
    renderAll();
  } else if (savedAuthMode === 'guest' || !hasFirebaseConfig) {
    showAppScreen();
    renderAccountBar();
    renderAll();
  } else {
    showAuthScreen();
  }

  if (hasFirebaseConfig) {
    if (loginGoogleBtn) {
      loginGoogleBtn.disabled = true;
    }
    import('./sync.js?v=11')
      .then(({ initCloudSync }) => {
        cloudSync = initCloudSync({
          onAuthChange(user) {
            if (user) {
              const guestState = !currentUid ? state : null;
              currentUser = user;
              currentUid = user.uid;
              localStorage.setItem(AUTH_MODE_KEY, 'google');
              writeLastUser(user);

              const userKey = getActiveStorageKey();
              const hasSavedUserCache = localStorage.getItem(userKey) !== null;
              state = hasSavedUserCache ? loadState(userKey) : sanitizeState(guestState || loadState(userKey));
              saveState(true);
              showAppScreen();
              renderAccountBar();
              renderAll();
              return;
            }

            currentUser = null;
            currentUid = null;
            writeLastUser(null);

            const mode = localStorage.getItem(AUTH_MODE_KEY);
            if (mode === 'guest') {
              state = loadState(STORAGE_KEY);
              showAppScreen();
              renderAccountBar();
              renderAll();
            } else {
              localStorage.removeItem(AUTH_MODE_KEY);
              state = loadState(STORAGE_KEY);
              showAuthScreen();
            }
          },
          getLocalState() {
            return state;
          },
          applyRemoteState(remote) {
            state = sanitizeState(remote);
            saveState(true);
            renderAll();
          }
        });
        if (loginGoogleBtn) {
          loginGoogleBtn.disabled = false;
        }
      })
      .catch((err) => {
        console.error('Sync module error:', err);
        if (loginGoogleBtn) {
          loginGoogleBtn.disabled = false;
        }
      });
  }
})();
