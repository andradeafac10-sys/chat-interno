// Toca um som de duas notas curtas, no estilo do "pop" de mensagem do WhatsApp.
export function playNotificationSound() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const notas = [
      { freq: 1046, inicio: 0, duracao: 0.09 },  // primeira nota, mais aguda
      { freq: 1318, inicio: 0.07, duracao: 0.13 }, // segunda nota, um pouco mais alta e mais longa
    ];
    notas.forEach(({ freq, inicio, duracao }) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = "sine";
      o.frequency.setValueAtTime(freq, ctx.currentTime + inicio);
      g.gain.setValueAtTime(0.0001, ctx.currentTime + inicio);
      g.gain.exponentialRampToValueAtTime(0.22, ctx.currentTime + inicio + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + inicio + duracao);
      o.connect(g);
      g.connect(ctx.destination);
      o.start(ctx.currentTime + inicio);
      o.stop(ctx.currentTime + inicio + duracao);
    });
  } catch (err) {
    // navegador bloqueou áudio automático (comum antes da 1a interação do usuário) — sem problema, ignora
  }
}

// Alerta de comunicado geral: duas notas em sequência, mais insistente que o blip normal.
function playAlertBeep(ctx) {
  const notes = [
    { freq: 988, start: 0, dur: 0.22 },
    { freq: 740, start: 0.26, dur: 0.28 },
  ];
  notes.forEach(({ freq, start, dur }) => {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = "square";
    o.frequency.setValueAtTime(freq, ctx.currentTime + start);
    g.gain.setValueAtTime(0.0001, ctx.currentTime + start);
    g.gain.exponentialRampToValueAtTime(0.16, ctx.currentTime + start + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + dur);
    o.connect(g);
    g.connect(ctx.destination);
    o.start(ctx.currentTime + start);
    o.stop(ctx.currentTime + start + dur);
  });
}

/**
 * Começa a tocar o alerta do comunicado em loop (a cada 1,6s).
 * Devolve uma função que, quando chamada, para o alerta.
 */
export function startAlertLoop() {
  let ctx = null;
  let timer = null;

  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    // Se o navegador tiver suspendido o áudio, tenta retomar
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    playAlertBeep(ctx);
    timer = setInterval(() => {
      try {
        if (ctx.state === "suspended") ctx.resume().catch(() => {});
        playAlertBeep(ctx);
      } catch (err) { /* ignora */ }
    }, 1600);
  } catch (err) {
    // navegador bloqueou o áudio — o alerta visual (piscar) continua funcionando
  }

  return function stopAlertLoop() {
    if (timer) clearInterval(timer);
    try { ctx?.close(); } catch (err) { /* ignora */ }
  };
}

// Beep do alerta de reunião — três notas em "sino" (onda senoidal, mais
// suave que o beep quadrado do comunicado), pra dar pra diferenciar de
// ouvido que é sobre reunião e não um comunicado geral.
function playReuniaoBeep(ctx) {
  const notes = [
    { freq: 784, start: 0, dur: 0.18 },
    { freq: 988, start: 0.2, dur: 0.18 },
    { freq: 1175, start: 0.4, dur: 0.3 },
  ];
  notes.forEach(({ freq, start, dur }) => {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(freq, ctx.currentTime + start);
    g.gain.setValueAtTime(0.0001, ctx.currentTime + start);
    g.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + start + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + dur);
    o.connect(g);
    g.connect(ctx.destination);
    o.start(ctx.currentTime + start);
    o.stop(ctx.currentTime + start + dur);
  });
}

/**
 * Mesmo esquema do startAlertLoop (comunicado), só que com o som da reunião.
 * Devolve uma função que para o alerta.
 */
export function startReuniaoAlertLoop() {
  let ctx = null;
  let timer = null;

  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    playReuniaoBeep(ctx);
    timer = setInterval(() => {
      try {
        if (ctx.state === "suspended") ctx.resume().catch(() => {});
        playReuniaoBeep(ctx);
      } catch (err) { /* ignora */ }
    }, 1800);
  } catch (err) {
    // navegador bloqueou o áudio — o alerta visual (piscar) continua funcionando
  }

  return function stopReuniaoAlertLoop() {
    if (timer) clearInterval(timer);
    try { ctx?.close(); } catch (err) { /* ignora */ }
  };
}

// Som de feedback novo: três notas descendo, tom mais "quente" (dente de
// serra suave), bem diferente do "pop" comum — pra dar pra reconhecer de
// ouvido que é um feedback, sem nem olhar a tela.
export function playFeedbackSound() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const notas = [
      { freq: 880, inicio: 0, duracao: 0.11 },
      { freq: 698, inicio: 0.09, duracao: 0.11 },
      { freq: 587, inicio: 0.18, duracao: 0.18 },
    ];
    notas.forEach(({ freq, inicio, duracao }) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = "triangle";
      o.frequency.setValueAtTime(freq, ctx.currentTime + inicio);
      g.gain.setValueAtTime(0.0001, ctx.currentTime + inicio);
      g.gain.exponentialRampToValueAtTime(0.2, ctx.currentTime + inicio + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + inicio + duracao);
      o.connect(g);
      g.connect(ctx.destination);
      o.start(ctx.currentTime + inicio);
      o.stop(ctx.currentTime + inicio + duracao);
    });
  } catch (err) {
    // navegador bloqueou áudio automático — sem problema, ignora
  }
}

// Som de treinamento novo na Trilha do Conhecimento: duas notas subindo, tom
// mais "de estudo/aula" (onda quadrada suave), diferente dos outros três.
export function playTrilhaSound() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const notas = [
      { freq: 523, inicio: 0, duracao: 0.12 },
      { freq: 784, inicio: 0.11, duracao: 0.2 },
    ];
    notas.forEach(({ freq, inicio, duracao }) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = "sine";
      o.frequency.setValueAtTime(freq, ctx.currentTime + inicio);
      g.gain.setValueAtTime(0.0001, ctx.currentTime + inicio);
      g.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + inicio + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + inicio + duracao);
      o.connect(g);
      g.connect(ctx.destination);
      o.start(ctx.currentTime + inicio);
      o.stop(ctx.currentTime + inicio + duracao);
    });
  } catch (err) {
    // navegador bloqueou áudio automático — sem problema, ignora
  }
}

// Musiquinha de chamado novo: pequena melodia alegre de 5 notas (onda seno +
// harmônico suave), bem diferente dos outros avisos — dá pra saber de ouvido
// que chegou um chamado pra você.
export function playChamadoSound() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const melodia = [
      { freq: 659, inicio: 0.0, duracao: 0.16 },
      { freq: 784, inicio: 0.16, duracao: 0.16 },
      { freq: 988, inicio: 0.32, duracao: 0.16 },
      { freq: 784, inicio: 0.52, duracao: 0.16 },
      { freq: 1319, inicio: 0.68, duracao: 0.45 },
    ];
    melodia.forEach(({ freq, inicio, duracao }) => {
      [1, 2].forEach((mult) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = "sine";
        o.frequency.setValueAtTime(freq * mult, ctx.currentTime + inicio);
        const pico = mult === 1 ? 0.22 : 0.05;
        g.gain.setValueAtTime(0.0001, ctx.currentTime + inicio);
        g.gain.exponentialRampToValueAtTime(pico, ctx.currentTime + inicio + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + inicio + duracao);
        o.connect(g);
        g.connect(ctx.destination);
        o.start(ctx.currentTime + inicio);
        o.stop(ctx.currentTime + inicio + duracao + 0.02);
      });
    });
    setTimeout(() => { try { ctx.close(); } catch (e) { /* ignora */ } }, 1800);
  } catch (err) {
    // navegador bloqueou áudio automático — sem problema, ignora
  }
}

// Alerta de NOVO CHAMADO (tela cheia): "ding-dong" de duas notas em sino, em loop.
function playChamadoAlertBeep(ctx) {
  [{ freq: 880, start: 0, dur: 0.35 }, { freq: 659, start: 0.3, dur: 0.6 }].forEach(({ freq, start, dur }) => {
    [1, 2].forEach((m) => {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.type = "sine"; o.frequency.setValueAtTime(freq * m, ctx.currentTime + start);
      g.gain.setValueAtTime(0.0001, ctx.currentTime + start);
      g.gain.exponentialRampToValueAtTime(m === 1 ? 0.2 : 0.06, ctx.currentTime + start + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + dur);
      o.connect(g); g.connect(ctx.destination); o.start(ctx.currentTime + start); o.stop(ctx.currentTime + start + dur);
    });
  });
}
export function startChamadoAlertLoop() {
  let ctx = null; let timer = null;
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    playChamadoAlertBeep(ctx);
    timer = setInterval(() => { try { if (ctx.state === "suspended") ctx.resume().catch(() => {}); playChamadoAlertBeep(ctx); } catch {} }, 2200);
  } catch {}
  return function stop() { if (timer) clearInterval(timer); try { ctx?.close(); } catch {} };
}

// Alerta de LEMBRETE (despertador): quatro notas agudas rápidas, em loop.
function playLembreteBeep(ctx) {
  [1319, 1568, 1319, 1568].forEach((freq, i) => {
    const start = i * 0.16, dur = 0.14;
    const o = ctx.createOscillator(); const g = ctx.createGain();
    o.type = "triangle"; o.frequency.setValueAtTime(freq, ctx.currentTime + start);
    g.gain.setValueAtTime(0.0001, ctx.currentTime + start);
    g.gain.exponentialRampToValueAtTime(0.22, ctx.currentTime + start + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + dur);
    o.connect(g); g.connect(ctx.destination); o.start(ctx.currentTime + start); o.stop(ctx.currentTime + start + dur);
  });
}
export function startLembreteAlertLoop() {
  let ctx = null; let timer = null;
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    playLembreteBeep(ctx);
    timer = setInterval(() => { try { if (ctx.state === "suspended") ctx.resume().catch(() => {}); playLembreteBeep(ctx); } catch {} }, 1500);
  } catch {}
  return function stop() { if (timer) clearInterval(timer); try { ctx?.close(); } catch {} };
}

// Alerta de rotinas pendentes (justificativa): tom descendente e grave.
function playJustificativaBeep(ctx) {
  [[523, 0], [415, 0.3], [330, 0.6]].forEach(([freq, start]) => {
    const dur = 0.5;
    const o = ctx.createOscillator(); const g = ctx.createGain();
    o.type = "triangle"; o.frequency.setValueAtTime(freq, ctx.currentTime + start);
    g.gain.setValueAtTime(0.0001, ctx.currentTime + start);
    g.gain.exponentialRampToValueAtTime(0.22, ctx.currentTime + start + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + dur);
    o.connect(g); g.connect(ctx.destination); o.start(ctx.currentTime + start); o.stop(ctx.currentTime + start + dur);
  });
}
export function startJustificativaAlertLoop() {
  let ctx = null, timer = null;
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    playJustificativaBeep(ctx);
    timer = setInterval(() => { try { if (ctx.state === "suspended") ctx.resume().catch(() => {}); playJustificativaBeep(ctx); } catch {} }, 2400);
  } catch {}
  return function stop() { if (timer) clearInterval(timer); try { ctx?.close(); } catch {} };
}
