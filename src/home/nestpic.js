// One frame from a Nest camera's live view. Only a browser page can open that kind of stream, so a hidden, empty one
// does it and is closed straight after. go(offer) hands our half of the call to Google and gives back theirs.
const page = {
  offer: `(async () => {
    const pc = window.pc = new RTCPeerConnection(); window.v = document.createElement('video'); v.muted = true;
    pc.ontrack = (e) => { if (e.track.kind === 'video') { v.srcObject = new MediaStream([e.track]); v.play(); } };
    pc.addTransceiver('audio', { direction: 'recvonly' }); pc.addTransceiver('video', { direction: 'recvonly' }); pc.createDataChannel('data'); // Google wants exactly these three, in this order
    await pc.setLocalDescription(await pc.createOffer());
    for (let i = 0; i < 20 && pc.iceGatheringState !== 'complete'; i++) await new Promise(r => setTimeout(r, 100));
    return pc.localDescription.sdp; })()`,
  frame: (sdp) => `(async () => {
    await pc.setRemoteDescription({ type: 'answer', sdp: ${JSON.stringify(sdp)} });
    for (let i = 0; i < 150; i++) {
      await new Promise(r => setTimeout(r, 100)); if (!v.videoWidth || v.currentTime < 2) continue; // the first moments are blurry
      const c = document.createElement('canvas'), k = Math.min(1, 960 / v.videoWidth); c.width = v.videoWidth * k; c.height = v.videoHeight * k;
      c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); const out = c.toDataURL('image/jpeg', 0.8); pc.close(); return out;
    }
    pc.close(); return null; })()`
};
async function grab(go) {
  const { BrowserWindow } = require('electron');
  const w = new BrowserWindow({ show: false, width: 320, height: 240, skipTaskbar: true, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  try {
    await w.loadURL('data:text/html,<title>Nest</title>');
    const answer = await go(await w.webContents.executeJavaScript(page.offer)); if (!answer) throw new Error('Google didn\'t open the live view.');
    const img = await w.webContents.executeJavaScript(page.frame(answer)); if (!img) throw new Error('The camera didn\'t send a picture in time.');
    return img;
  } finally { w.destroy(); }
}
module.exports = { grab };
