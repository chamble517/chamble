// 东莞理工学院莞城校区大学物理：驻波法声速测量互动仿真实验
// 逻辑严格围绕文档流程：标准接线、连续波谐振、S2 单向移动、12 组极大值、最小二乘拟合。

const labBoard = document.getElementById('labBoard');
const wireCanvas = document.getElementById('wireCanvas');
const wireCtx = wireCanvas.getContext('2d');
const scopeCanvas = document.getElementById('scopeCanvas');
const scopeCtx = scopeCanvas.getContext('2d');
const fitCanvas = document.getElementById('fitCanvas');
const fitCtx = fitCanvas.getContext('2d');

const sourceDevice = document.getElementById('sourceDevice');
const scopeDevice = document.getElementById('scopeDevice');
const sourcePower = document.getElementById('sourcePower');
const scopePower = document.getElementById('scopePower');
const connectionStatus = document.getElementById('connectionStatus');
const scopeBadge = document.getElementById('scopeBadge');
const wireList = document.getElementById('wireList');

const frequencyDisplay = document.getElementById('frequencyDisplay');
const frequencyRange = document.getElementById('frequencyRange');
const frequencyMetric = document.getElementById('frequencyMetric');
const resonanceMetric = document.getElementById('resonanceMetric');
const distanceDisplay = document.getElementById('distanceDisplay');
const distanceRange = document.getElementById('distanceRange');
const distanceMetric = document.getElementById('distanceMetric');
const s2Handle = document.getElementById('s2Handle');
const rackRail = document.getElementById('rackRail');
const txLevel = document.getElementById('txLevel');
const rxGain = document.getElementById('rxGain');
const temperatureInput = document.getElementById('temperatureInput');

const amplitudeReadout = document.getElementById('amplitudeReadout');
const amplitudeMeter = document.getElementById('amplitudeMeter');
const peakHint = document.getElementById('peakHint');
const theoryMetric = document.getElementById('theoryMetric');
const slopeMetric = document.getElementById('slopeMetric');
const lambdaMetric = document.getElementById('lambdaMetric');
const speedMetric = document.getElementById('speedMetric');
const errorMetric = document.getElementById('errorMetric');
const uncertaintyMetric = document.getElementById('uncertaintyMetric');
const feedbackText = document.getElementById('feedbackText');
const recordButton = document.getElementById('recordButton');
const clearData = document.getElementById('clearData');
const copyReport = document.getElementById('copyReport');
const recordBody = document.getElementById('recordBody');
const reportOutput = document.getElementById('reportOutput');
const nextPeak = document.getElementById('nextPeak');
const resetRun = document.getElementById('resetRun');

const stepWiring = document.getElementById('stepWiring');
const stepPower = document.getElementById('stepPower');
const stepTune = document.getElementById('stepTune');
const stepMove = document.getElementById('stepMove');
const stepRecord = document.getElementById('stepRecord');
const stepFit = document.getElementById('stepFit');

const MIN_DISTANCE_MM = 50;
const MAX_DISTANCE_MM = 280;
const START_DISTANCE_MM = 50;
const RESONANCE_KHZ = 37;
const LORENTZ_HALF_WIDTH_KHZ = 2;
const RESONANCE_THRESHOLD = 0.9;
const PEAK_RECORD_THRESHOLD = 0.9;
const REQUIRED_RECORDS = 12;

const portNames = {
  'source-s1': '信号源 S1',
  'source-s2': '信号源 S2',
  'source-y1': '信号源 Y1',
  'source-y2': '信号源 Y2',
  'rack-s1': '测试架 S1',
  'rack-s2': '测试架 S2',
  'scope-ch1': '示波器 CH1',
  'scope-ch2': '示波器 CH2'
};

const STANDARD_CONNECTIONS = [
  { id: 'tx', from: 'source-s1', to: 'rack-s1', label: '信号源 S1 → 测试架 S1' },
  { id: 'ch1', from: 'source-y1', to: 'scope-ch1', label: '信号源 Y1 → 示波器 CH1' },
  { id: 'rx', from: 'rack-s2', to: 'source-s2', label: '测试架 S2 → 信号源 S2' },
  { id: 'ch2', from: 'source-y2', to: 'scope-ch2', label: '信号源 Y2 → 示波器 CH2' }
];

const requiredConnections = STANDARD_CONNECTIONS.map((connection) => pairKey(connection.from, connection.to));
const standardConnectionByKey = new Map(STANDARD_CONNECTIONS.map((connection) => [pairKey(connection.from, connection.to), connection]));

const state = {
  frequencyKHz: 37,
  distanceMm: START_DISTANCE_MM,
  temperatureC: 25,
  txLevel: 6,
  rxGain: 6,
  signalMode: 'continuous',
  sourceOn: false,
  scopeOn: false,
  frequencyTouched: false,
  selectedPort: null,
  wireDrag: null,
  wires: [],
  records: [],
  lastPeakIndex: null,
  fit: null,
  reverseWarningShown: false,
  recordLockedByReverse: false,
  dragStartX: 0,
  dragStartDistance: START_DISTANCE_MM,
  draggingS2: false
};

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function pairKey(a, b) {
  return [a, b].sort().join('|');
}

function format(value, digits = 2) {
  return Number.isFinite(value) ? value.toFixed(digits) : '--';
}

function getTheorySpeed() {
  // 空气中声速随温度变化：v = 331.5 * sqrt(1 + t / 273.15)，单位 m/s。
  return 331.5 * Math.sqrt(1 + state.temperatureC / 273.15);
}

function getWavelengthMm() {
  // f 以 kHz 输入时，v(m/s) / f(kHz) 的数值正好为波长 mm。
  return getTheorySpeed() / state.frequencyKHz;
}

function getHalfWavelengthMm() {
  return getWavelengthMm() / 2;
}

function getFrequencyResponse() {
  // 洛伦兹谐振曲线：A(f)=A0/[1+((f-f0)/Δf)^2]，A0 归一化为 1。
  const normalizedOffset = (state.frequencyKHz - RESONANCE_KHZ) / LORENTZ_HALF_WIDTH_KHZ;
  return 1 / (1 + normalizedOffset * normalizedOffset);
}

function isResonanceFound() {
  return state.frequencyTouched && getFrequencyResponse() >= RESONANCE_THRESHOLD;
}

function getNearestPeak() {
  const half = getHalfWavelengthMm();
  const index = Math.max(0, Math.round(state.distanceMm / half));
  const position = index * half;
  const offset = state.distanceMm - position;
  return { index, position, offset, half };
}

function getStandingWaveFactor() {
  // 驻波振幅空间项：|cos(2πx/λ)|，x 与 λ 均使用 mm。
  const phase = 2 * Math.PI * state.distanceMm / getWavelengthMm();
  return Math.abs(Math.cos(phase));
}

function getAmplitude() {
  // 接收端总振幅：A(x)=A(f)*|cos(2πx/λ)|。
  return clamp(getFrequencyResponse() * getStandingWaveFactor(), 0, 1);
}

function getPhysicsState() {
  const peak = getNearestPeak();
  const v = getTheorySpeed();
  const lambdaMm = getWavelengthMm();
  const Af = getFrequencyResponse();
  const standingFactor = getStandingWaveFactor();
  const Ax = clamp(Af * standingFactor, 0, 1);
  return {
    fKHz: state.frequencyKHz,
    xMm: state.distanceMm,
    v,
    lambdaMm,
    halfLambdaMm: lambdaMm / 2,
    Af,
    standingFactor,
    Ax,
    peak
  };
}

function isExperimentReady() {
  return isWiringCorrect() && state.sourceOn && state.scopeOn && state.signalMode === 'continuous' && state.frequencyTouched && isResonanceFound();
}

function isWiringCorrect() {
  if (state.wires.length !== requiredConnections.length) return false;
  const actual = new Set(state.wires.map((wire) => pairKey(wire.from, wire.to)));
  if (actual.size !== requiredConnections.length) return false;
  return requiredConnections.every((key) => actual.has(key));
}

function getStandardConnection(portA, portB) {
  const key = pairKey(portA, portB);
  return standardConnectionByKey.get(key) || null;
}

function setFeedback(message, type = 'ok') {
  feedbackText.textContent = message;
  feedbackText.classList.toggle('warn', type === 'warn');
  feedbackText.classList.toggle('error', type === 'error');
}

function resizeCanvasToElement(canvas, ctx) {
  const rect = canvas.getBoundingClientRect();
  const ratio = window.devicePixelRatio || 1;
  const width = Math.max(1, Math.round(rect.width * ratio));
  const height = Math.max(1, Math.round(rect.height * ratio));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  return { width: rect.width, height: rect.height };
}

function getPortCenter(portId) {
  const port = document.querySelector(`[data-port="${portId}"]`);
  const boardRect = labBoard.getBoundingClientRect();
  const rect = port.getBoundingClientRect();
  return {
    x: rect.left + rect.width / 2 - boardRect.left,
    y: rect.top + rect.height / 2 - boardRect.top
  };
}

function getBoardPoint(clientX, clientY) {
  const boardRect = labBoard.getBoundingClientRect();
  return {
    x: clientX - boardRect.left,
    y: clientY - boardRect.top
  };
}

function getNearestPort(clientX, clientY, excludedPortId = null) {
  const boardPoint = getBoardPoint(clientX, clientY);
  let nearest = null;
  document.querySelectorAll('.port').forEach((port) => {
    const portId = port.dataset.port;
    if (portId === excludedPortId) return;
    const center = getPortCenter(portId);
    const distance = Math.hypot(center.x - boardPoint.x, center.y - boardPoint.y);
    if (!nearest || distance < nearest.distance) {
      nearest = { id: portId, element: port, distance };
    }
  });
  return nearest && nearest.distance <= 86 ? nearest : null;
}

function hasConnection(portA, portB) {
  const key = pairKey(portA, portB);
  return state.wires.some((wire) => pairKey(wire.from, wire.to) === key);
}

function getPortWire(portId) {
  return state.wires.find((wire) => wire.from === portId || wire.to === portId) || null;
}

function getCorrectWireCount() {
  return state.wires.filter((wire) => getStandardConnection(wire.from, wire.to)).length;
}

function getWrongWires() {
  return state.wires.filter((wire) => !getStandardConnection(wire.from, wire.to));
}

function addWire(from, to) {
  if (!from || !to || from === to) return false;
  if (isWiringCorrect()) {
    setFeedback('4条标准接线已完成，实验已解锁。');
    return false;
  }
  const key = pairKey(from, to);
  if (hasConnection(from, to)) {
    setFeedback('这根导线已经存在。', 'warn');
    return false;
  }
  if (getPortWire(from) || getPortWire(to)) {
    setFeedback('每个接口只能连接一根导线。如需更改，请先点击列表中的 × 移除原导线。', 'warn');
    return false;
  }
  if (state.wires.length >= requiredConnections.length) {
    setFeedback('接线错误，请按手册完成4条标准接线', 'error');
    return false;
  }
  state.wires.push({ from, to });
  const standard = getStandardConnection(from, to);
  if (isWiringCorrect()) {
    setFeedback('4条标准接线已完成，实验已解锁。');
  } else if (standard) {
    setFeedback(`已连接：${standard.label}。继续完成4条标准接线。`);
  } else {
    setFeedback('接线错误，请按手册完成4条标准接线', 'error');
  }
  return true;
}

function renderWires() {
  const rect = labBoard.getBoundingClientRect();
  const ratio = window.devicePixelRatio || 1;
  wireCanvas.width = Math.round(rect.width * ratio);
  wireCanvas.height = Math.round(rect.height * ratio);
  wireCanvas.style.width = `${rect.width}px`;
  wireCanvas.style.height = `${rect.height}px`;
  wireCtx.setTransform(ratio, 0, 0, ratio, 0, 0);
  wireCtx.clearRect(0, 0, rect.width, rect.height);

  state.wires.forEach((wire, index) => {
    const start = getPortCenter(wire.from);
    const end = getPortCenter(wire.to);
    const midX = (start.x + end.x) / 2;
    const sag = 38 + index * 7;
    const color = requiredConnections.includes(pairKey(wire.from, wire.to)) ? '#3f8060' : '#b65f58';

    wireCtx.beginPath();
    wireCtx.moveTo(start.x, start.y);
    wireCtx.bezierCurveTo(midX, start.y + sag, midX, end.y - sag, end.x, end.y);
    wireCtx.lineWidth = 4;
    wireCtx.lineCap = 'round';
    wireCtx.strokeStyle = color;
    wireCtx.shadowColor = 'rgba(36, 54, 66, 0.22)';
    wireCtx.shadowBlur = 4;
    wireCtx.stroke();
    wireCtx.shadowBlur = 0;

    wireCtx.fillStyle = color;
    wireCtx.beginPath();
    wireCtx.arc(start.x, start.y, 5, 0, Math.PI * 2);
    wireCtx.arc(end.x, end.y, 5, 0, Math.PI * 2);
    wireCtx.fill();
  });

  if (state.wireDrag) {
    const start = getPortCenter(state.wireDrag.from);
    const end = state.wireDrag.current;
    const target = state.wireDrag.target;
    wireCtx.beginPath();
    wireCtx.moveTo(start.x, start.y);
    wireCtx.lineTo(end.x, end.y);
    wireCtx.lineWidth = 3;
    wireCtx.lineCap = 'round';
    wireCtx.setLineDash([8, 6]);
    wireCtx.strokeStyle = target ? '#3f8060' : '#ba833c';
    wireCtx.stroke();
    wireCtx.setLineDash([]);
    wireCtx.fillStyle = target ? '#3f8060' : '#ba833c';
    wireCtx.beginPath();
    wireCtx.arc(end.x, end.y, 5, 0, Math.PI * 2);
    wireCtx.fill();
  }
}

function updatePortViews() {
  document.querySelectorAll('.port').forEach((port) => {
    const portId = port.dataset.port;
    const connected = state.wires.some((wire) => wire.from === portId || wire.to === portId);
    const dragTarget = state.wireDrag && state.wireDrag.target === portId;
    port.classList.toggle('selected', state.selectedPort === portId || (state.wireDrag && state.wireDrag.from === portId));
    port.classList.toggle('drop-target', Boolean(dragTarget));
    port.classList.toggle('connected', connected);
  });
}

function renderWireList() {
  wireList.innerHTML = '';
  const wireMap = new Map(state.wires.map((wire) => [pairKey(wire.from, wire.to), wire]));
  STANDARD_CONNECTIONS.forEach((standard, index) => {
    const li = document.createElement('li');
    const key = pairKey(standard.from, standard.to);
    const wire = wireMap.get(key);
    li.classList.toggle('pending', !wire);
    li.classList.toggle('wired', Boolean(wire));
    li.innerHTML = `<span>${index + 1}. ${standard.label}${wire ? '' : '（待接）'}</span>`;
    if (wire) {
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = '×';
      remove.title = '移除这根导线';
      remove.addEventListener('click', () => {
        const targetIndex = state.wires.findIndex((item) => pairKey(item.from, item.to) === key);
        if (targetIndex >= 0) {
          state.wires.splice(targetIndex, 1);
        }
        state.selectedPort = null;
        state.wireDrag = null;
        updateAll();
      });
      li.appendChild(remove);
    }
    wireList.appendChild(li);
  });

  getWrongWires().forEach((wire, wrongIndex) => {
    const li = document.createElement('li');
    li.className = 'wrong';
    li.innerHTML = `<span>错线 ${wrongIndex + 1}. ${portNames[wire.from]} ↔ ${portNames[wire.to]}</span>`;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = '×';
    remove.title = '移除这根错线';
    remove.addEventListener('click', () => {
      const targetIndex = state.wires.findIndex((item) => pairKey(item.from, item.to) === pairKey(wire.from, wire.to));
      if (targetIndex >= 0) {
        state.wires.splice(targetIndex, 1);
      }
      state.selectedPort = null;
      state.wireDrag = null;
      updateAll();
    });
    li.appendChild(remove);
    wireList.appendChild(li);
  });
}

function updateConnectionStatus() {
  const correctCount = getCorrectWireCount();
  const wrongCount = getWrongWires().length;
  connectionStatus.classList.remove('ok', 'bad');
  if (isWiringCorrect()) {
    connectionStatus.textContent = '接线正确';
    connectionStatus.classList.add('ok');
    if (feedbackText.classList.contains('error') && feedbackText.textContent.includes('接线错误')) {
      setFeedback('4条标准接线已完成，实验已解锁。');
    }
  } else if (wrongCount > 0) {
    connectionStatus.textContent = '接线错误';
    connectionStatus.classList.add('bad');
    setFeedback('接线错误，请按手册完成4条标准接线', 'error');
  } else {
    connectionStatus.textContent = `已接 ${correctCount}/4`;
  }
}

function beginWireDrag(event, portId) {
  event.preventDefault();
  const point = getBoardPoint(event.clientX, event.clientY);
  state.selectedPort = null;
  state.wireDrag = {
    from: portId,
    current: point,
    target: null,
    captureElement: event.currentTarget
  };
  event.currentTarget.setPointerCapture(event.pointerId);
  setFeedback(`从 ${portNames[portId]} 拖到目标接口，靠近后会自动吸附。`, 'warn');
  updatePortViews();
  renderWires();
}

function moveWireDrag(event) {
  if (!state.wireDrag) return;
  state.wireDrag.current = getBoardPoint(event.clientX, event.clientY);
  const nearest = getNearestPort(event.clientX, event.clientY, state.wireDrag.from);
  state.wireDrag.target = nearest ? nearest.id : null;
  updatePortViews();
  renderWires();
}

function finishWireDrag(event) {
  if (!state.wireDrag) return;
  const from = state.wireDrag.from;
  const target = state.wireDrag.target || getNearestPort(event.clientX, event.clientY, from)?.id;
  const captureElement = state.wireDrag.captureElement;
  state.wireDrag = null;
  state.selectedPort = null;
  if (target) {
    addWire(from, target);
  } else {
    setFeedback('未靠近有效接口，导线未连接。', 'warn');
  }
  if (captureElement && captureElement.hasPointerCapture && captureElement.hasPointerCapture(event.pointerId)) {
    captureElement.releasePointerCapture(event.pointerId);
  }
  updateAll();
}

function clearWiring() {
  state.wires = [];
  state.selectedPort = null;
  state.wireDrag = null;
  setFeedback('接线已清空，实验数据保留。', 'warn');
  updateAll();
}

function setPower(kind, enabled) {
  if (kind === 'source') {
    state.sourceOn = enabled;
    sourcePower.classList.toggle('on', enabled);
    sourcePower.setAttribute('aria-pressed', String(enabled));
    sourcePower.querySelector('b').textContent = enabled ? 'ON' : 'OFF';
    sourceDevice.classList.toggle('powered', enabled);
  } else {
    state.scopeOn = enabled;
    scopePower.classList.toggle('on', enabled);
    scopePower.setAttribute('aria-pressed', String(enabled));
    scopePower.querySelector('b').textContent = enabled ? 'ON' : 'OFF';
    scopeDevice.classList.toggle('powered', enabled);
  }
  if (enabled && !isWiringCorrect()) {
    setFeedback('接线错误，请按手册完成4条标准接线', 'error');
  } else {
    setFeedback(enabled ? '仪器已打开，请保持连续波并调谐到 CH2 振幅最大。' : '仪器已关闭。', enabled ? 'ok' : 'warn');
  }
  updateAll();
}

function setSignalMode(mode) {
  state.signalMode = mode;
  document.querySelectorAll('[data-mode]').forEach((button) => {
    const active = button.dataset.mode === mode;
    button.classList.toggle('active', active);
    button.classList.toggle('invalid', active && mode === 'pulse');
  });
  if (mode === 'pulse') {
    setFeedback('脉冲模式用于时差法，驻波法禁用。请切回连续波。', 'error');
  } else {
    setFeedback('连续波模式已启用，可进行驻波法。');
  }
  updateAll();
}

function setFrequency(value) {
  if (!isWiringCorrect()) {
    frequencyRange.value = state.frequencyKHz.toFixed(2);
    setFeedback('接线错误，请按手册完成4条标准接线', 'error');
    return;
  }
  const previousFrequency = state.frequencyKHz;
  let clearedByFrequencyChange = false;
  state.frequencyTouched = true;
  state.frequencyKHz = clamp(Number(value), 25, 45);
  if (state.records.length > 0 && Math.abs(previousFrequency - state.frequencyKHz) > 0.0001) {
    state.records = [];
    state.lastPeakIndex = null;
    state.fit = null;
    state.recordLockedByReverse = false;
    clearedByFrequencyChange = true;
    setFeedback('频率已改变，原 12 组采样条件失效，位置数据已清空。请重新寻找极大值。', 'warn');
  }
  frequencyRange.value = state.frequencyKHz.toFixed(2);
  if (clearedByFrequencyChange) {
    updateAll(false);
    return;
  }
  const physics = getPhysicsState();
  if (isResonanceFound()) {
    setFeedback(`谐振点：A(f)=${format(physics.Af, 2)}，CH2振幅随驻波位置实时变化。`);
  } else {
    setFeedback(`未找到谐振点：A(f)=${format(physics.Af, 2)}，请继续向 37.00 kHz 微调。`, 'warn');
  }
  updateAll(false);
}

function trySetDistance(value) {
  if (!isWiringCorrect()) {
    distanceRange.value = state.distanceMm.toFixed(1);
    setFeedback('接线错误，请按手册完成4条标准接线', 'error');
    return;
  }
  const next = clamp(Number(value), MIN_DISTANCE_MM, MAX_DISTANCE_MM);
  if (next < state.distanceMm - 0.0001) {
    distanceRange.value = state.distanceMm.toFixed(1);
    const message = 'S2 必须单向移动，反向移动会引入回程误差，本次操作无效。';
    if (!state.reverseWarningShown) {
      state.reverseWarningShown = true;
      alert(message);
    }
    state.recordLockedByReverse = true;
    setFeedback(message, 'error');
    updateAll(false);
    return;
  }
  state.distanceMm = Number(next.toFixed(1));
  state.reverseWarningShown = false;
  updateAll(false);
}

function resetExperimentRun() {
  state.distanceMm = START_DISTANCE_MM;
  state.records = [];
  state.lastPeakIndex = null;
  state.fit = null;
  state.reverseWarningShown = false;
  state.recordLockedByReverse = false;
  setFeedback('已重新开始本轮驻波法采样。S2 回到起点，后续仍需单向移动。', 'warn');
  updateAll();
}

function moveToNextPeak() {
  if (!isWiringCorrect()) {
    setFeedback('接线错误，请按手册完成4条标准接线', 'error');
    return;
  }
  const physics = getPhysicsState();
  const currentPeak = physics.peak;
  const nextIndex = currentPeak.position > state.distanceMm + 0.05
    ? currentPeak.index
    : currentPeak.index + 1;
  const nextPosition = nextIndex * physics.halfLambdaMm;
  if (nextPosition > MAX_DISTANCE_MM) {
    setFeedback('S2 已接近导轨末端，无法继续移动到下一个极大点。', 'warn');
    return;
  }
  trySetDistance(Number(nextPosition.toFixed(1)));
}

function updateS2Visual() {
  const railRect = rackRail.getBoundingClientRect();
  const handleWidth = s2Handle.offsetWidth || 72;
  const startLeft = 104;
  const usableWidth = Math.max(80, railRect.width - handleWidth - startLeft - 16);
  const fraction = (state.distanceMm - MIN_DISTANCE_MM) / (MAX_DISTANCE_MM - MIN_DISTANCE_MM);
  const left = startLeft + usableWidth * fraction;
  s2Handle.style.left = `${left}px`;
}

function beginS2Drag(event) {
  state.draggingS2 = true;
  state.reverseWarningShown = false;
  state.dragStartX = event.clientX;
  state.dragStartDistance = state.distanceMm;
  s2Handle.setPointerCapture(event.pointerId);
}

function moveS2Drag(event) {
  if (!state.draggingS2) return;
  const railRect = rackRail.getBoundingClientRect();
  const deltaPx = event.clientX - state.dragStartX;
  const mmPerPx = (MAX_DISTANCE_MM - MIN_DISTANCE_MM) / Math.max(80, railRect.width - s2Handle.offsetWidth - 120);
  const next = state.dragStartDistance + deltaPx * mmPerPx;
  trySetDistance(Math.round(next * 10) / 10);
}

function finishS2Drag(event) {
  state.draggingS2 = false;
  if (s2Handle.hasPointerCapture(event.pointerId)) {
    s2Handle.releasePointerCapture(event.pointerId);
  }
}

function recordCurrentPoint() {
  if (!isWiringCorrect()) {
    setFeedback('接线错误，请按手册完成4条标准接线', 'error');
    return;
  }
  if (!state.sourceOn || !state.scopeOn) {
    setFeedback('请先打开信号源和示波器。', 'error');
    return;
  }
  if (state.signalMode !== 'continuous') {
    setFeedback('驻波法只允许连续波模式，脉冲模式下记录无效。', 'error');
    return;
  }
  if (!state.frequencyTouched) {
    setFeedback('请先逐位调节频率，使 CH2 振幅达到最大并确认谐振。', 'warn');
    return;
  }
  if (!isResonanceFound()) {
    setFeedback('未找到谐振点，禁止记录数据。请把频率调到 37.00 kHz 附近。', 'error');
    return;
  }
  if (state.recordLockedByReverse) {
    setFeedback('刚才发生过反向移动，记录功能已锁定。请点击“重新开始”后重新单向采样。', 'error');
    return;
  }
  if (state.records.length >= REQUIRED_RECORDS) {
    setFeedback('12 组数据已记录完成，已自动执行最小二乘拟合。');
    return;
  }

  const physics = getPhysicsState();
  if (physics.Ax < PEAK_RECORD_THRESHOLD) {
    setFeedback(`当前不是波峰位置，无法记录。A(x)=${format(physics.Ax, 2)}，请移动到 A(x)≥0.90 的位置。`, 'warn');
    return;
  }

  if (state.lastPeakIndex !== null && physics.peak.index <= state.lastPeakIndex) {
    setFeedback('必须继续单向移动到后续波峰，不能重复记录同一波峰。', 'error');
    return;
  }

  const duplicated = state.records.some((record) => Math.abs(record.positionMm - physics.xMm) < 1);
  if (duplicated) {
    setFeedback('该极大位置已经记录，请继续单向移动到下一个极大值。', 'warn');
    return;
  }

  state.records.push({
    x: state.records.length + 1,
    positionMm: physics.xMm,
    frequencyKHz: physics.fKHz,
    peakIndex: physics.peak.index,
    amplitude: physics.Ax
  });
  state.lastPeakIndex = physics.peak.index;
  setFeedback(`已记录 L${state.records.length} = ${format(physics.xMm, 1)} mm，f=${format(physics.fKHz, 2)} kHz，A(x)=${format(physics.Ax, 2)}。`);

  if (state.records.length === REQUIRED_RECORDS) {
    state.fit = calculateLeastSquares(state.records);
    setFeedback('12 组数据已记录完成，最小二乘拟合已自动完成。');
  }
  updateAll();
}

function calculateLeastSquares(records) {
  const n = records.length;
  const sumX = records.reduce((sum, record) => sum + record.x, 0);
  const sumY = records.reduce((sum, record) => sum + record.positionMm, 0);
  const meanFrequencyKHz = records.reduce((sum, record) => sum + record.frequencyKHz, 0) / n;
  const meanX = sumX / n;
  const meanY = sumY / n;
  let sxx = 0;
  let sxy = 0;
  records.forEach((record) => {
    sxx += Math.pow(record.x - meanX, 2);
    sxy += (record.x - meanX) * (record.positionMm - meanY);
  });
  const k = sxy / sxx;
  const b = meanY - k * meanX;
  let sse = 0;
  records.forEach((record) => {
    const fitted = k * record.x + b;
    sse += Math.pow(record.positionMm - fitted, 2);
  });
  const variance = n > 2 ? sse / (n - 2) : 0;
  const uk = Math.sqrt(variance / sxx);
  const lambdaMm = 2 * k;
  const speed = lambdaMm * meanFrequencyKHz;
  const theory = getTheorySpeed();
  const relativeError = Math.abs(speed - theory) / theory * 100;
  const uncertainty = 2 * uk * meanFrequencyKHz;
  return { k, b, lambdaMm, speed, theory, relativeError, uncertainty, sse, meanFrequencyKHz };
}

function clearRecords() {
  state.records = [];
  state.lastPeakIndex = null;
  state.fit = null;
  setFeedback('12 组位置数据已清空。S2 当前位置不回退，如需重做请点击“重新开始”。', 'warn');
  updateAll();
}

async function copyReportText() {
  reportOutput.select();
  try {
    await navigator.clipboard.writeText(reportOutput.value);
    setFeedback('实验报告数据表格已复制。');
  } catch (error) {
    document.execCommand('copy');
    setFeedback('已选中报告文本，可直接粘贴到实验报告。');
  }
}

function renderRecords() {
  recordBody.innerHTML = '';
  for (let i = 0; i < REQUIRED_RECORDS; i += 1) {
    const record = state.records[i];
    const row = document.createElement('tr');
    if (record) {
      row.innerHTML = `
        <td>L<sub>${record.x}</sub> / ${record.x}</td>
        <td>${format(record.positionMm, 1)}</td>
        <td>${record.peakIndex} / ${format(record.frequencyKHz, 2)} kHz</td>
        <td>${format(record.amplitude, 2)}</td>
      `;
    } else {
      row.innerHTML = `
        <td>L<sub>${i + 1}</sub> / ${i + 1}</td>
        <td class="empty">待记录</td>
        <td class="empty">--</td>
        <td class="empty">--</td>
      `;
    }
    recordBody.appendChild(row);
  }
}

function renderReport() {
  const lines = [];
  lines.push('东莞理工学院实验报告数据');
  lines.push('课程：大学物理');
  lines.push('实验名称：声速测量（驻波法/共振干涉法）');
  lines.push('实验室：306');
  lines.push('指导教师：周忠诚');
  lines.push('实验设备：SV-DH-3A 声速测试仪、SVX-5 信号源、数字示波器');
  lines.push('');
  lines.push(`室温 t = ${format(state.temperatureC, 1)} ℃`);
  lines.push(`当前信号频率 f = ${format(state.frequencyKHz, 2)} kHz`);
  lines.push('');
  lines.push('序号x\tLᵢ/mm\t记录频率/kHz\t峰值序号\tCH2相对振幅');
  for (let i = 0; i < REQUIRED_RECORDS; i += 1) {
    const record = state.records[i];
    if (record) {
      lines.push(`${record.x}\t${format(record.positionMm, 1)}\t${format(record.frequencyKHz, 2)}\t${record.peakIndex}\t${format(record.amplitude, 2)}`);
    } else {
      lines.push(`${i + 1}\t\t\t\t`);
    }
  }
  lines.push('');
  lines.push('数据处理公式：L = kx + b；k = λ/2；λ = 2k；v = λf；v₀ = 331.5×√(1+t/273.15)。');
  if (state.fit) {
    lines.push(`拟合直线：L = ${format(state.fit.k, 4)}x + ${format(state.fit.b, 4)}`);
    lines.push(`平均记录频率 f̄ = ${format(state.fit.meanFrequencyKHz, 4)} kHz`);
    lines.push(`k = ${format(state.fit.k, 4)} mm，λ = ${format(state.fit.lambdaMm, 4)} mm`);
    lines.push(`测量声速 v = ${format(state.fit.speed, 2)} m/s`);
    lines.push(`理论声速 v₀ = ${format(state.fit.theory, 2)} m/s`);
    lines.push(`相对误差 = ${format(state.fit.relativeError, 2)} %`);
    lines.push(`简化不确定度 u(v) = ${format(state.fit.uncertainty, 2)} m/s`);
  } else {
    lines.push('拟合结果：录满 12 组极大位置后自动生成。');
  }
  reportOutput.value = lines.join('\n');
}

function drawScopeGrid(width, height, powered) {
  scopeCtx.fillStyle = powered ? '#dcefd8' : '#20323c';
  scopeCtx.fillRect(0, 0, width, height);
  scopeCtx.lineWidth = 1;
  scopeCtx.strokeStyle = powered ? 'rgba(36, 54, 66, 0.22)' : 'rgba(255, 255, 255, 0.08)';
  for (let x = 0; x <= width; x += width / 10) {
    scopeCtx.beginPath();
    scopeCtx.moveTo(x, 0);
    scopeCtx.lineTo(x, height);
    scopeCtx.stroke();
  }
  for (let y = 0; y <= height; y += height / 8) {
    scopeCtx.beginPath();
    scopeCtx.moveTo(0, y);
    scopeCtx.lineTo(width, y);
    scopeCtx.stroke();
  }
  recordButton.disabled = state.records.length >= REQUIRED_RECORDS;
  recordButton.textContent = state.records.length >= REQUIRED_RECORDS
    ? '12 组数据已完成'
    : `记录当前振幅最大位置（${state.records.length}/${REQUIRED_RECORDS}）`;
}

function drawMessage(width, height, message) {
  scopeCtx.fillStyle = state.scopeOn && isWiringCorrect() ? 'rgba(36, 54, 66, 0.76)' : '#d7f7cb';
  scopeCtx.font = '700 16px Microsoft YaHei, Arial';
  scopeCtx.textAlign = 'center';
  scopeCtx.textBaseline = 'middle';
  scopeCtx.fillText(message, width / 2, height / 2);
}

function drawSine(width, centerY, amplitude, cycles, phase, color) {
  scopeCtx.save();
  scopeCtx.beginPath();
  scopeCtx.lineWidth = 2.4;
  scopeCtx.strokeStyle = color;
  scopeCtx.shadowColor = color;
  scopeCtx.shadowBlur = 5;
  for (let x = 0; x <= width; x += 2) {
    const t = x / width;
    const y = centerY - Math.sin(t * Math.PI * 2 * cycles + phase) * amplitude;
    if (x === 0) scopeCtx.moveTo(x, y);
    else scopeCtx.lineTo(x, y);
  }
  scopeCtx.stroke();
  scopeCtx.restore();
}

function drawScope(timestamp) {
  const { width, height } = resizeCanvasToElement(scopeCanvas, scopeCtx);
  drawScopeGrid(width, height, state.scopeOn && isWiringCorrect());

  let badge = 'READY';
  if (!state.scopeOn) {
    badge = 'POWER OFF';
    drawMessage(width, height, 'POWER OFF');
  } else if (!isWiringCorrect()) {
    badge = 'CHECK WIRING';
    drawMessage(width, height, 'CHECK WIRING');
  } else if (!state.sourceOn) {
    badge = 'NO SOURCE';
    drawMessage(width, height, 'NO SOURCE');
  } else if (state.signalMode !== 'continuous') {
    badge = 'PULSE MODE';
    drawMessage(width, height, '驻波法仅连续波');
  } else {
    const physics = getPhysicsState();
    const amplitude = physics.Ax;
    const cycles = clamp(physics.fKHz / 4.8, 5, 10);
    const phase = timestamp / 260;
    const ch1Amp = height * 0.16 * clamp(state.txLevel / 6, 0.35, 1.7);
    const ch2Amp = height * 0.22 * amplitude * clamp(state.rxGain / 6, 0.35, 1.7);
    drawSine(width, height * 0.34, ch1Amp, cycles, phase, '#315f77');
    drawSine(width, height * 0.66, Math.max(2, ch2Amp), cycles, phase + 2 * Math.PI * physics.xMm / physics.lambdaMm, '#2f7f5f');
    scopeCtx.fillStyle = 'rgba(36, 54, 66, 0.78)';
    scopeCtx.font = '700 12px Microsoft YaHei, Arial';
    scopeCtx.textAlign = 'left';
    scopeCtx.fillText('CH1 发射波形', 12, 20);
    scopeCtx.fillText(`CH2 接收波形  A(f)=${format(physics.Af, 2)}  A(x)=${format(amplitude, 2)}`, 12, height * 0.52);
    badge = isResonanceFound() ? 'RESONANCE' : 'LOW AMP';
  }

  scopeBadge.textContent = badge;
  requestAnimationFrame(drawScope);
}

function drawFitChart() {
  const { width, height } = resizeCanvasToElement(fitCanvas, fitCtx);
  fitCtx.clearRect(0, 0, width, height);
  fitCtx.fillStyle = '#fffdf5';
  fitCtx.fillRect(0, 0, width, height);
  fitCtx.strokeStyle = 'rgba(36, 54, 66, 0.15)';
  fitCtx.lineWidth = 1;
  for (let x = 40; x < width - 16; x += 34) {
    fitCtx.beginPath();
    fitCtx.moveTo(x, 14);
    fitCtx.lineTo(x, height - 34);
    fitCtx.stroke();
  }
  for (let y = 14; y < height - 34; y += 28) {
    fitCtx.beginPath();
    fitCtx.moveTo(40, y);
    fitCtx.lineTo(width - 16, y);
    fitCtx.stroke();
  }

  fitCtx.strokeStyle = '#2d4553';
  fitCtx.lineWidth = 2;
  fitCtx.beginPath();
  fitCtx.moveTo(40, 14);
  fitCtx.lineTo(40, height - 34);
  fitCtx.lineTo(width - 16, height - 34);
  fitCtx.stroke();

  if (state.records.length === 0) {
    fitCtx.fillStyle = 'rgba(36, 54, 66, 0.62)';
    fitCtx.font = '700 14px Microsoft YaHei, Arial';
    fitCtx.textAlign = 'center';
    fitCtx.fillText('等待记录 L₁~L₁₂', width / 2, height / 2);
    return;
  }

  const xs = state.records.map((record) => record.x);
  const ys = state.records.map((record) => record.positionMm);
  const minX = 1;
  const maxX = REQUIRED_RECORDS;
  const minY = Math.min(...ys) - 2;
  const maxY = Math.max(...ys) + 2;
  const plotX = (x) => 40 + (x - minX) / (maxX - minX) * (width - 66);
  const plotY = (y) => height - 34 - (y - minY) / Math.max(1, maxY - minY) * (height - 52);

  fitCtx.fillStyle = '#315f77';
  state.records.forEach((record) => {
    fitCtx.beginPath();
    fitCtx.arc(plotX(record.x), plotY(record.positionMm), 4.5, 0, Math.PI * 2);
    fitCtx.fill();
  });

  if (state.fit) {
    fitCtx.strokeStyle = '#2f7f5f';
    fitCtx.lineWidth = 2.4;
    fitCtx.beginPath();
    fitCtx.moveTo(plotX(minX), plotY(state.fit.k * minX + state.fit.b));
    fitCtx.lineTo(plotX(maxX), plotY(state.fit.k * maxX + state.fit.b));
    fitCtx.stroke();
  }

  fitCtx.fillStyle = 'rgba(36, 54, 66, 0.78)';
  fitCtx.font = '700 12px Microsoft YaHei, Arial';
  fitCtx.textAlign = 'right';
  fitCtx.fillText('x', width - 18, height - 13);
  fitCtx.textAlign = 'left';
  fitCtx.fillText('L/mm', 8, 18);
}

function updateMetrics() {
  const physics = getPhysicsState();
  const amplitude = physics.Ax;
  const nearestPeak = physics.peak;
  frequencyDisplay.value = format(state.frequencyKHz, 2);
  frequencyMetric.textContent = `${format(state.frequencyKHz, 2)} kHz`;
  distanceDisplay.value = format(state.distanceMm, 1);
  distanceMetric.textContent = `${format(state.distanceMm, 1)} mm`;
  theoryMetric.textContent = `${format(physics.v, 2)} m/s`;
  resonanceMetric.textContent = isResonanceFound() ? '谐振点' : `A(f)=${format(physics.Af, 2)}`;
  amplitudeReadout.textContent = format(amplitude, 2);
  amplitudeMeter.value = amplitude;

  if (!isWiringCorrect()) {
    peakHint.textContent = '请先完成4条标准接线。';
  } else if (!state.sourceOn || !state.scopeOn) {
    peakHint.textContent = '请打开信号源和示波器。';
  } else if (state.signalMode !== 'continuous') {
    peakHint.textContent = '驻波法仅允许连续波模式。';
  } else if (!isResonanceFound()) {
    peakHint.textContent = `未找到谐振点：A(f)=${format(physics.Af, 2)}，请微调至 37.00 kHz。`;
  } else if (state.recordLockedByReverse) {
    peakHint.textContent = '发生过反向移动，记录已锁定，请点击“重新开始”。';
  } else if (amplitude >= PEAK_RECORD_THRESHOLD) {
    peakHint.textContent = `波峰位置，可记录。A(x)=${format(amplitude, 2)}，λ=${format(physics.lambdaMm, 3)} mm，最近峰位 ${format(nearestPeak.position, 1)} mm。`;
  } else {
    peakHint.textContent = `当前不是波峰。A(x)=${format(amplitude, 2)}，最近峰位 ${format(nearestPeak.position, 1)} mm，峰间距 λ/2=${format(physics.halfLambdaMm, 3)} mm。`;
  }

  if (state.fit) {
    slopeMetric.textContent = `${format(state.fit.k, 4)} mm`;
    lambdaMetric.textContent = `${format(state.fit.lambdaMm, 4)} mm`;
    speedMetric.textContent = `${format(state.fit.speed, 2)} m/s`;
    errorMetric.textContent = `${format(state.fit.relativeError, 2)} %`;
    uncertaintyMetric.textContent = `${format(state.fit.uncertainty, 2)} m/s`;
    document.getElementById('fitFormula').textContent = `L = ${format(state.fit.k, 4)}x + ${format(state.fit.b, 4)}，斜率 k = λ/2。`;
  } else {
    slopeMetric.textContent = '-- mm';
    lambdaMetric.textContent = '-- mm';
    speedMetric.textContent = '-- m/s';
    errorMetric.textContent = '-- %';
    uncertaintyMetric.textContent = '-- m/s';
    document.getElementById('fitFormula').textContent = '录满 12 组数据后自动拟合：L = kx + b。';
  }
}

function updateStepViews() {
  stepWiring.classList.toggle('done', isWiringCorrect());
  stepPower.classList.toggle('done', isWiringCorrect() && state.sourceOn && state.scopeOn && state.signalMode === 'continuous');
  stepTune.classList.toggle('done', isExperimentReady());
  stepMove.classList.toggle('done', state.distanceMm > START_DISTANCE_MM && isExperimentReady());
  stepRecord.classList.toggle('done', state.records.length >= REQUIRED_RECORDS);
  stepFit.classList.toggle('done', Boolean(state.fit));
}

function updateAll(includeCanvas = true) {
  if (state.fit && state.records.length === REQUIRED_RECORDS) {
    state.fit = calculateLeastSquares(state.records);
  }
  frequencyRange.value = state.frequencyKHz.toFixed(2);
  distanceRange.value = state.distanceMm.toFixed(1);
  temperatureInput.value = state.temperatureC.toFixed(1);
  updateConnectionStatus();
  updatePortViews();
  renderWireList();
  renderRecords();
  renderReport();
  updateMetrics();
  updateStepViews();
  updateS2Visual();
  if (includeCanvas) renderWires();
  drawFitChart();
}

function bindEvents() {
  document.querySelectorAll('.port').forEach((port) => {
    port.addEventListener('pointerdown', (event) => beginWireDrag(event, port.dataset.port));
  });

  window.addEventListener('pointermove', moveWireDrag);
  window.addEventListener('pointerup', finishWireDrag);
  window.addEventListener('pointercancel', finishWireDrag);

  document.getElementById('clearWires').addEventListener('click', clearWiring);
  sourcePower.addEventListener('click', () => setPower('source', !state.sourceOn));
  scopePower.addEventListener('click', () => setPower('scope', !state.scopeOn));

  document.querySelectorAll('[data-mode]').forEach((button) => {
    button.addEventListener('click', () => setSignalMode(button.dataset.mode));
  });

  frequencyRange.addEventListener('input', () => setFrequency(frequencyRange.value));
  document.querySelectorAll('[data-freq-step]').forEach((button) => {
    button.addEventListener('click', () => {
      setFrequency(state.frequencyKHz + Number(button.dataset.freqStep));
    });
  });

  distanceRange.addEventListener('input', () => trySetDistance(distanceRange.value));
  document.querySelectorAll('[data-move-step]').forEach((button) => {
    button.addEventListener('click', () => trySetDistance(state.distanceMm + Number(button.dataset.moveStep)));
  });
  nextPeak.addEventListener('click', moveToNextPeak);
  resetRun.addEventListener('click', resetExperimentRun);

  s2Handle.addEventListener('pointerdown', beginS2Drag);
  s2Handle.addEventListener('pointermove', moveS2Drag);
  s2Handle.addEventListener('pointerup', finishS2Drag);
  s2Handle.addEventListener('pointercancel', finishS2Drag);

  txLevel.addEventListener('input', () => {
    state.txLevel = Number(txLevel.value);
    updateAll(false);
  });
  rxGain.addEventListener('input', () => {
    state.rxGain = Number(rxGain.value);
    updateAll(false);
  });
  temperatureInput.addEventListener('input', () => {
    const previousTemperature = state.temperatureC;
    state.temperatureC = clamp(Number(temperatureInput.value) || 0, 0, 40);
    if (state.records.length > 0 && Math.abs(previousTemperature - state.temperatureC) > 0.0001) {
      state.records = [];
      state.lastPeakIndex = null;
      state.fit = null;
      state.recordLockedByReverse = false;
      setFeedback('室温已改变，理论声速与波长条件已更新，原采样数据已清空。', 'warn');
    }
    updateAll(false);
  });

  recordButton.addEventListener('click', recordCurrentPoint);
  clearData.addEventListener('click', clearRecords);
  copyReport.addEventListener('click', copyReportText);
  window.addEventListener('resize', () => updateAll());
}

function init() {
  bindEvents();
  updateAll();
  requestAnimationFrame(drawScope);
}

init();
