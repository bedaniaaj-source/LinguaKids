import {useCallback, useEffect, useId, useRef, useState} from "react";
import {stopSpeech} from "./speech";
import {Button} from "./ui";
import {PhotoVocabularyCard} from "./PhotoVocabularyCard";
import {PhotoReference} from "./PhotoReference";
import {onlinePhotoCrop} from "./online-photo-crop";
import {objectVocabulary, photoObjectName} from "./object-vocabulary";
import {prepareScanPhoto} from "./photo-quality";
import {withPhotoTimeout} from "./photo-timeout";

const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const PHOTO_ACCEPT = PHOTO_TYPES.join(",");
const PHOTO_LIMIT = 12_000_000;
const MODEL_PREPARATION_TIMEOUT_MS = 28_000;
const SCAN_TIMEOUT_MS = 22_000;
const FOCUSED_SCAN_TIMEOUT_MS = 32_000;
const REFINEMENT_TIMEOUT_MS = 5_000;
const OBJECT_FALLBACK_TIMEOUT_MS = 28_000;
const ONLINE_COMPARISON_TIMEOUT_MS = 80_000;
const INITIAL_FOCUS = {x: .5, y: .5, size: .75, selected: false};
const CAMERA_SHIFTS = {ArrowLeft: [-.08, 0], ArrowRight: [.08, 0], ArrowUp: [0, -.08], ArrowDown: [0, .08]};
const SCENE_OBJECTS = new Set(["chair", "bench", "couch", "dining table", "bed", "tv", "sink", "refrigerator", "toilet", "potted plant"]);
// These broad detector labels can hide more useful names in the selected crop.
const DETAIL_LABELS = new Set(["donut", "orange", "sports ball", "cup", "bottle", "book", "cell phone", "umbrella", "spoon"]);

function focusBounds({x, y, size}) {
  const start = center => Math.min(1 - size, Math.max(0, center - size / 2));
  return {left: start(x), top: start(y), size};
}

const clampPosition = value => Math.max(0, Math.min(1, value));

function visibleCameraArea(video) {
  const {videoWidth, videoHeight, clientWidth, clientHeight} = video;
  if (!clientWidth || !clientHeight) return {left: 0, top: 0, width: videoWidth, height: videoHeight};
  const scale = Math.max(clientWidth / videoWidth, clientHeight / videoHeight);
  const width = clientWidth / scale;
  const height = clientHeight / scale;
  return {left: (videoWidth - width) / 2, top: (videoHeight - height) / 2, width, height};
}

function pointerPosition(event) {
  if (event.detail === 0) return {x: .5, y: .5};
  const {left, top, width, height} = event.currentTarget.getBoundingClientRect();
  if (!width || !height) return null;
  return {x: clampPosition((event.clientX - left) / width), y: clampPosition((event.clientY - top) / height)};
}

function focusCamera(track, point) {
  const modes = track?.getCapabilities?.().focusMode;
  if (!modes?.length || !track.applyConstraints) return;
  const mode = ["single-shot", "continuous"].find(value => modes.includes(value));
  if (mode) void track.applyConstraints({advanced: [{focusMode: mode, pointsOfInterest: [point]}]}).catch(() => {});
}

function prepareScanner(options) {
  return import("./scan-objects").then(({warmObjectScanner}) => warmObjectScanner(options)).catch(() => {});
}

function cameraErrorKind(error) {
  switch (error?.name) {
    case "NotAllowedError":
    case "PermissionDeniedError":
    case "SecurityError":
      return window.self === window.top ? "denied" : "embedded";
    case "NotFoundError":
      return "missing";
    case "NotReadableError":
    case "AbortError":
      return "unavailable";
    default:
      return "failed";
  }
}

export function StudentPhotoTool({language, grade, repository, studentToken, initialCamera, initialPhoto}) {
  const [selection, setSelection] = useState({name: null, target: "fil"});
  const onlineCheck = studentToken && repository?.config?.CLOUD_VISION_AVAILABLE
    ? (crop, signal) => repository.api("/v1/ai/student-object-vision", {crop, student_token: studentToken}, {student: true, signal})
    : null;
  return <div className="translator-workspace">
    <ObjectTranslator language={language} grade={grade} target={selection.target} selected={selection.name}
      onlineCheck={onlineCheck} initialCamera={initialCamera} initialPhoto={initialPhoto}
      onUse={(item, target) => {
        stopSpeech();
        setSelection({name: item.en, target});
      }}
      onReset={() => setSelection(current => ({...current, name: null}))}/>
  </div>;
}

export function ObjectTranslator({language, target, selected, grade, disabled = false, onUse, onReset, onBusyChange, onlineCheck, initialCamera = false, initialPhoto}) {
  const input = useRef(null);
  const captureInput = useRef(null);
  const video = useRef(null);
  const camera = useRef(null);
  const cameraScanner = useRef(null);
  const cameraRequest = useRef(0);
  const scanRequest = useRef(0);
  const onlineRequest = useRef(null);
  const cameraId = useId();
  const cameraHintId = useId();
  const cameraHelpId = useId();
  const headingId = useId();
  const [cameraState, setCameraState] = useState("closed");
  const [cameraIssue, setCameraIssue] = useState("");
  const [referenceMode, setReferenceMode] = useState(false);
  const [referenceKind, setReferenceKind] = useState("book");
  const [focus, setFocus] = useState(INITIAL_FOCUS);
  const [scanState, setScanState] = useState("");
  const [modelProgress, setModelProgress] = useState(0);
  const [photoResult, setPhotoResult] = useState(null);
  const [photo, setPhoto] = useState(null);
  const [pendingPreview, setPendingPreview] = useState("");
  const cameraOpen = cameraState !== "closed";
  const crop = focusBounds(focus);
  const scanning = ["preparing", "scanning", "comparing", "downloading", "checkingOnline"].includes(scanState);
  const busy = cameraOpen || scanning;
  const say = (en, fil) => language === "fil" ? fil : en;
  const active = photoResult?.objects.find(item => item.en === selected);
  const box = active?.box;
  const preview = photoResult?.preview || pendingPreview;

  const releaseCamera = useCallback(() => {
    cameraRequest.current++;
    camera.current?.getTracks().forEach(track => track.stop());
    camera.current = null;
    if (video.current) video.current.srcObject = null;
  }, []);

  useEffect(() => () => {
    scanRequest.current++;
    onlineRequest.current?.abort();
    onlineRequest.current = null;
    releaseCamera();
  }, [releaseCamera]);
  useEffect(() => { onBusyChange?.(busy); }, [busy, onBusyChange]);
  useEffect(() => {
    if (!photo || !URL.createObjectURL) {
      setPendingPreview("");
      return;
    }
    const url = URL.createObjectURL(photo.blob);
    setPendingPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);
  useEffect(() => {
    if (cameraState === "preview" && video.current) video.current.srcObject = camera.current;
  }, [cameraState]);

  const messages = {
    preparing: say("Loading the camera scanner…", "Nilo-load ang scanner ng camera…"),
    scanning: say("Looking for objects…", "Naghahanap ng mga bagay…"),
    comparing: say("Checking the photo with a more detailed model…", "Sinusuri ang larawan gamit ang mas detalyadong modelo…"),
    downloading: say(`Downloading the camera model · ${modelProgress}%`, `Dina-download ang camera model · ${modelProgress}%`),
    camera_model_download: say("The camera model download was interrupted. Retry this photo to continue.",
      "Naputol ang pag-download ng camera model. Suriin ulit ang larawan para magpatuloy."),
    downloadPaused: say("Scan paused. Retry this photo or use the online check.",
      "Naka-pause ang scan. Suriin ulit ang larawan o gamitin ang online check."),
    compareEmpty: say("I couldn’t find a reliable match. Tap Upload photo and choose a clearer picture.",
      "Walang sapat na tugma. Pindutin ang Mag-upload ng larawan at pumili ng mas malinaw na kuha."),
    checkingOnline: say("Checking the selected crop online…", "Sinusuri online ang napiling bahagi…"),
    onlineUnavailable: say("The online photo check is unavailable. You can still scan on this device.",
      "Hindi magamit ang online na pagsusuri. Puwede pa ring mag-scan sa device."),
    onlineUnclear: say("The online model could not identify the object clearly. Try a closer photo.",
      "Hindi matiyak ng online model ang bagay. Subukan ang mas malapit na kuha."),
    onlineResult: say("Suggested by the online model. Check that the name matches the photo.",
      "Mungkahi ng online model. Tingnan kung tugma ang pangalan sa larawan."),
    compareKept: say("The detailed check found no stronger match. The first result is still shown.",
      "Walang mas malinaw na tugma sa masusing pagsusuri. Nakikita pa rin ang unang resulta."),
    ready: say("Tap the photo to check another object, or change the language.", "Pindutin ang larawan para suriin ang ibang bagay, o palitan ang wika."),
    empty: say("I couldn’t recognize an object. Tap Upload photo and choose a clear picture of the whole object.",
      "Walang nakilalang bagay. Pindutin ang Mag-upload ng larawan at pumili ng malinaw na kuha ng buong bagay."),
    targetEmpty: say("I couldn’t identify that object. Tap Upload photo and choose a closer, clearer picture.",
      "Hindi ko nakilala ang bagay. Pindutin ang Mag-upload ng larawan at pumili ng malinaw na kuha mula sa mas malapit."),
    retake: say("Try a sharper photo with more light. Hold the phone still and tap the object to focus.",
      "Kumuha ulit sa mas maliwanag na lugar. Hawakan nang steady ang phone at pindutin ang bagay para mag-focus."),
    chooseObject: say("Two possible matches. Choose the one that looks right, or try another photo.",
      "May dalawang posibleng tugma. Piliin ang tama o kumuha ulit ng larawan."),
    invalid: say("Choose a JPG, PNG, or WebP photo up to 12 MB.", "Pumili ng JPG, PNG, o WebP na hanggang 12 MB."),
    failed: say("Couldn’t check this photo. Try again or tap Upload photo.",
      "Hindi nasuri ang larawan. Subukan ulit o pindutin ang Mag-upload ng larawan."),
    unreadable_photo: say("This photo couldn’t be opened. Take a new photo or choose a different file.",
      "Hindi mabuksan ang larawan. Kumuha ulit o pumili ng ibang file."),
    models_unavailable: say("The object scanner couldn’t start. Retry this photo.",
      "Hindi nagbukas ang scanner. Suriin ulit ang larawang ito."),
    scan_timeout: say("This scan took too long. Retry this photo or upload a new one.",
      "Natagalan ang pagsuri. Suriin ulit ang larawan o mag-upload ng bago."),
  };
  const cameraHelp = {
    denied: [say("Camera access is off", "Naka-block ang camera"),
      say("In the browser’s site settings, set Camera to Allow, then try again. On a phone, also check the browser’s camera permission in device settings.",
        "Sa settings ng site sa browser, piliin ang Camera → Allow, saka subukan ulit. Sa phone, tingnan din ang camera permission ng browser sa settings ng device.")],
    embedded: [say("Camera access is blocked in this preview", "Naka-block ang camera sa preview na ito"),
      say("Open LinguaKids in its own browser tab, then allow Camera in the site settings.",
        "Buksan ang LinguaKids sa sariling browser tab, saka payagan ang Camera sa settings ng site.")],
    insecure: [say("Live camera needs a secure connection", "Kailangan ng secure na koneksyon para sa live camera"),
      say("Open LinguaKids using its HTTPS address, or choose a photo here.",
        "Buksan ang HTTPS link ng LinguaKids o pumili ng larawan dito.")],
    unsupported: [say("Live camera is unavailable here", "Hindi available ang live camera dito"),
      say("Open LinguaKids in Chrome, Edge, or Safari, or choose a photo here.",
        "Buksan ang LinguaKids sa Chrome, Edge, o Safari, o pumili ng larawan dito.")],
    missing: [say("No camera was found", "Walang nakitang camera"),
      say("Connect or enable a camera, then try again.", "Ikonekta o i-on ang camera, saka subukan ulit.")],
    unavailable: [say("The camera couldn’t start", "Hindi nagbukas ang camera"),
      say("Close other apps or tabs using the camera and try again. Check the device’s camera settings if it still won’t open.",
        "Isara ang ibang app o tab na gumagamit ng camera, saka subukan ulit. Tingnan ang camera settings ng device kung ayaw pa rin.")],
    failed: [say("Couldn’t open the camera", "Hindi mabuksan ang camera"),
      say("Try again or choose a photo to continue.", "Subukan ulit o pumili ng larawan para magpatuloy.")],
  }[cameraIssue];
  const embedded = window.self !== window.top;

  function closeCamera() {
    releaseCamera();
    setCameraState("closed");
  }

  async function openCamera() {
    if (disabled || busy) return;
    if (window.isSecureContext === false) {
      setCameraIssue("insecure");
      return;
    }
    const policy = document.permissionsPolicy ?? document.featurePolicy;
    if (policy?.allowsFeature?.("camera") === false) {
      setCameraIssue(embedded ? "embedded" : "unsupported");
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraIssue(embedded ? "embedded" : "unsupported");
      return;
    }
    stopSpeech();
    setCameraIssue("");
    setFocus(INITIAL_FOCUS);
    setCameraState("opening");
    const request = ++cameraRequest.current;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false, video: {facingMode: {ideal: "environment"}, width: {ideal: 1280}},
      });
      if (request !== cameraRequest.current) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      camera.current = stream;
      setCameraState("preview");
      if (!referenceMode) cameraScanner.current = prepareScanner({focused: true});
    } catch (error) {
      if (request !== cameraRequest.current) return;
      closeCamera();
      setCameraIssue(cameraErrorKind(error));
    }
  }

  async function scanPhoto(blob, options, compare = false) {
    const request = ++scanRequest.current;
    const keepCurrentResult = compare && photo?.blob === blob && photoResult?.objects.length;
    if (!keepCurrentResult) {
      onReset();
      setPhotoResult(null);
    }
    setCameraIssue("");
    setPendingPreview("");
    if (!PHOTO_TYPES.includes(blob.type) || !blob.size || blob.size > PHOTO_LIMIT) {
      setPhoto(null);
      setScanState("invalid");
      return;
    }
    setPhoto({blob, options, compare, id:request});
    stopSpeech();
    if (referenceMode) {
      setScanState("");
      return;
    }
    try {
      if (options?.focused && !compare && cameraScanner.current) {
        setScanState("preparing");
        await withPhotoTimeout(cameraScanner.current, MODEL_PREPARATION_TIMEOUT_MS).catch(() => {});
        if (request !== scanRequest.current) return;
      }
      setScanState(compare ? "comparing" : "scanning");
      const {blob: scanImage, retake} = await prepareScanPhoto(blob, options?.target)
        .catch(() => ({blob, retake: false}));
      if (request !== scanRequest.current) return;
      let result = {objects: []};
      let detectorError;
      if (!compare) {
        try {
          result = await withPhotoTimeout(import("./scan-objects")
            .then(({scanObjects}) => options ? scanObjects(scanImage, options) : scanObjects(scanImage)),
            options?.focused ? FOCUSED_SCAN_TIMEOUT_MS : SCAN_TIMEOUT_MS);
        } catch (error) {
          if (!["models_unavailable", "scan_timeout"].includes(error?.code)) throw error;
          detectorError = error;
        }
      }
      if (request !== scanRequest.current) return;
      const needsConfirmation = options?.target && result.objects.some(item =>
        SCENE_OBJECTS.has(item.en));
      const mightBeFlower = result.objects[0]?.en === "potted plant";
      const shouldCheckDetail = options?.target && DETAIL_LABELS.has(result.objects[0]?.en);
      if (!compare && !needsConfirmation && !mightBeFlower && !shouldCheckDetail) {
        const first = result.objects.find(item => item.en !== "person");
        if (first && first.evidence !== "confirmed-crop" && (first.score < .90 || SCENE_OBJECTS.has(first.en))) {
          const detail = await withPhotoTimeout(import("./visual-search")
            .then(({refinePhotoObject}) => refinePhotoObject(scanImage, options?.target, first.en)), REFINEMENT_TIMEOUT_MS)
            .catch(() => null);
          if (request !== scanRequest.current) return;
          if (detail && !result.objects.some(item => item.en === detail.en)) {
            result = {...result, objects: result.objects.map(item => item === first ? detail : item)};
          }
        }
      }
      const needsObject = result.objects.every(item => item.en === "person");
      if (compare || needsConfirmation || mightBeFlower || shouldCheckDetail || (needsObject && !retake)) {
        setScanState("comparing");
        const vision = await import("./visual-search");
        if (compare || needsObject) {
          await vision.prepareVisualModel(percent => {
            if (request !== scanRequest.current || percent === 100) return;
            setModelProgress(percent);
            setScanState("downloading");
          });
          if (request !== scanRequest.current) return;
          setScanState("comparing");
        }
        const match = await withPhotoTimeout(
          vision.searchPhotoObjects(scanImage, options?.target, {online: compare && !needsConfirmation}),
          compare ? ONLINE_COMPARISON_TIMEOUT_MS : needsObject ? OBJECT_FALLBACK_TIMEOUT_MS : REFINEMENT_TIMEOUT_MS,
        ).catch(error => {
          if (compare || error?.code === "scan_timeout" && !result.objects.length && !detectorError) throw error;
          return null;
        });
        if (request !== scanRequest.current) return;
        const onlyRegionGuess = needsConfirmation && result.objects[0]?.evidence === "target-region";
        if ((match && (!mightBeFlower || options?.target || compare || match.en === "flower")) || onlyRegionGuess) {
          result = {...result, objects: match ? [match] : []};
        }
      }
      if (options?.focused) result = {...result, objects: result.objects.filter(item => item.en !== "person")};
      if (!result.objects.length) {
        if (keepCurrentResult) {
          setScanState("compareKept");
          return;
        }
        if (!retake && !compare) {
          const candidates = await withPhotoTimeout(import("./visual-search")
            .then(({suggestPhotoObjects}) => suggestPhotoObjects(scanImage, options?.target)), REFINEMENT_TIMEOUT_MS)
            .catch(() => []);
          if (request !== scanRequest.current) return;
          if (candidates.length === 2) {
            setPhotoResult({...result, objects: candidates});
            setScanState("chooseObject");
            return;
          }
        }
        if (detectorError && !retake) throw detectorError;
        setScanState(retake ? "retake" : compare ? "compareEmpty" : options?.target ? "targetEmpty" : "empty");
        return;
      }
      setPhotoResult(result);
      onUse(result.objects.find(item => item.en !== "person") ?? result.objects[0], target);
      setScanState("ready");
    } catch (error) {
      if (request !== scanRequest.current) return;
      setScanState(keepCurrentResult ? "compareKept" :
        ["unreadable_photo", "models_unavailable", "scan_timeout", "camera_model_download"].includes(error?.code) ? error.code : "failed");
    }
  }

  async function checkOnline() {
    if (!onlineCheck || !photo || busy) return;
    const controller = new AbortController();
    onlineRequest.current?.abort();
    onlineRequest.current = controller;
    const timer = setTimeout(() => controller.abort(), 18000);
    setScanState("checkingOnline");
    try {
      const {crop, box, width, height} = await onlinePhotoCrop(photo.blob, photo.options?.target);
      if (controller.signal.aborted) throw new Error("Online check timed out.");
      const result = await onlineCheck(crop, controller.signal);
      if (onlineRequest.current !== controller) return;
      if (controller.signal.aborted) throw new Error("Online check timed out.");
      if (!result.object) {
        setScanState("onlineUnclear");
        return;
      }
      const {en, fil} = result.object;
      const item = {en, fil: Object.hasOwn(objectVocabulary, en) ? objectVocabulary[en] : fil, box};
      setPhotoResult({objects: [item], width, height});
      onUse(item, target);
      setScanState("onlineResult");
    } catch {
      if (onlineRequest.current === controller) setScanState("onlineUnavailable");
    } finally {
      clearTimeout(timer);
      if (onlineRequest.current === controller) onlineRequest.current = null;
    }
  }

  function uploadPhoto() {
    if (cameraOpen) closeCamera();
    if (!referenceMode) prepareScanner();
    input.current?.click();
  }

  function choosePhoto(event) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (file && !disabled && !busy) void scanPhoto(file);
  }

  function cameraReady(frame) {
    if (!frame.videoWidth || !frame.videoHeight) return;
    setCameraState(state => state === "preview" ? "ready" : state);
  }

  function selectTarget(event) {
    const point = pointerPosition(event);
    if (!point) return;
    setFocus(previous => ({...previous, ...point, selected: true}));
    const frame = video.current;
    const area = visibleCameraArea(frame);
    focusCamera(camera.current?.getVideoTracks?.()[0], {
      x: (area.left + point.x * area.width) / frame.videoWidth,
      y: (area.top + point.y * area.height) / frame.videoHeight,
    });
  }

  function selectPhotoObject(event) {
    const point = pointerPosition(event);
    if (photo && point) void scanPhoto(photo.blob, {focused: true, target: {x: 100 * point.x, y: 100 * point.y}});
  }

  function nudgeFocus(event) {
    if (!Object.hasOwn(CAMERA_SHIFTS, event.key)) return;
    event.preventDefault();
    const [dx, dy] = CAMERA_SHIFTS[event.key];
    setFocus(previous => ({...previous, selected: true,
      x: clampPosition(previous.x + dx), y: clampPosition(previous.y + dy)}));
  }

  async function takePhoto() {
    const frame = video.current;
    if (cameraState !== "ready" || !frame?.videoWidth || !frame.videoHeight) return;
    const request = cameraRequest.current;
    setCameraState("capturing");
    try {
      const canvas = document.createElement("canvas");
      const area = visibleCameraArea(frame);
      const x = Math.round(area.left + crop.left * area.width);
      const y = Math.round(area.top + crop.top * area.height);
      const width = Math.max(1, Math.round(area.left + (crop.left + crop.size) * area.width) - x);
      const height = Math.max(1, Math.round(area.top + (crop.top + crop.size) * area.height) - y);
      const targetPoint = focus.selected ? {
        x: clampPosition((area.left + focus.x * area.width - x) / width) * 100,
        y: clampPosition((area.top + focus.y * area.height - y) / height) * 100,
      } : null;
      const scale = Math.min(1, 1280 / Math.max(width, height));
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      canvas.getContext("2d").drawImage(frame, x, y, width, height, 0, 0, canvas.width, canvas.height);
      const photo = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.92));
      if (request !== cameraRequest.current) return;
      closeCamera();
      if (photo) void scanPhoto(photo, targetPoint ? {focused: true, target: targetPoint} : {focused: true});
      else setScanState("failed");
    } catch {
      if (request !== cameraRequest.current) return;
      closeCamera();
      setScanState("failed");
    }
  }

  useEffect(() => {
    if (!initialPhoto && !initialCamera) return;
    const frame = requestAnimationFrame(() => {
      if (initialPhoto) void scanPhoto(initialPhoto);
      else void openCamera();
    });
    return () => cancelAnimationFrame(frame);
  }, [initialCamera, initialPhoto]);

  return <section className="translator-scan" aria-labelledby={headingId} data-camera-open={cameraOpen}>
    <h3 id={headingId} className="translator-scan-title">{referenceMode
      ? say("Read labels and look up references", "Basahin ang label at hanapin ang sanggunian")
      : say("Find and translate objects", "Kilalanin at isalin ang mga bagay")}</h3>
    <div className="translator-scan-actions photo-purpose" role="group"
      aria-label={say("Scan type", "Uri ng pag-scan")} hidden={cameraOpen}>
      {[false,true].map(value=><Button key={String(value)} type="button" variant="secondary" aria-pressed={referenceMode===value}
        disabled={disabled || busy} onClick={()=>{
          if (referenceMode===value) return;
          onReset();stopSpeech();setPhoto(null);setPhotoResult(null);setPendingPreview("");setScanState("");setReferenceMode(value);
        }}>{value ? say("Labels & references", "Mga label at sanggunian") : say("Objects", "Mga bagay")}</Button>)}
    </div>
    <input type="file" accept={PHOTO_ACCEPT} hidden ref={input}
      aria-label={say("Choose a photo of objects", "Pumili ng larawan ng mga bagay")} disabled={disabled || scanning}
      onChange={choosePhoto}/>
    <div className="translator-scan-actions translator-photo-entry" hidden={cameraOpen}>
      <Button type="button" icon="camera" disabled={disabled || busy}
        aria-describedby={cameraHelp ? cameraHelpId : undefined} onClick={openCamera}>
        {cameraHelp ? say("Retry camera", "Subukan ulit") : photo ? say("Retake photo", "Kumuha ulit") : say("Open camera", "Buksan ang camera")}
      </Button>
      <Button type="button" variant="secondary" icon="upload" disabled={disabled || busy} onClick={uploadPhoto}>
        {say("Upload photo", "Mag-upload ng larawan")}
      </Button>
    </div>
    {!cameraOpen && cameraHelp && <div className="translator-camera-help">
      <div id={cameraHelpId} role="status">
        <strong>{cameraHelp[0]}</strong>
        <p>{cameraHelp[1]}</p>
      </div>
      {cameraIssue === "embedded" && <a className="button secondary"
        href={window.location.pathname + window.location.hash} target="_blank" rel="noopener noreferrer">
        {say("Open in a browser tab", "Buksan sa browser tab")}
      </a>}
      {"capture" in HTMLInputElement.prototype && <>
        <input ref={captureInput} type="file" accept={PHOTO_TYPES.join(",")} capture="environment" hidden
          aria-label={say("Device camera photo", "Larawan mula sa camera ng device")}
          disabled={disabled || busy} onChange={choosePhoto}/>
        <Button type="button" variant="secondary" icon="camera" disabled={disabled || busy}
          onClick={() => captureInput.current?.click()}>
          {say("Take photo on this device", "Kumuha ng larawan sa device")}
        </Button>
      </>}
    </div>}
    {cameraOpen ? <div className="translator-camera" id={cameraId}>
      {cameraState === "opening" && <p id={cameraHintId} role="status">
        {say("Choose Allow when your browser asks to use the camera.", "Piliin ang Allow kapag humingi ng camera permission ang browser.")}
      </p>}
      {cameraState !== "opening" && <div className="translator-camera-preview">
        <video ref={video} aria-label={say("Camera preview", "Preview ng camera")} autoPlay muted playsInline
          onLoadedData={event => cameraReady(event.currentTarget)}
          onCanPlay={event => cameraReady(event.currentTarget)}/>
        {["ready", "capturing"].includes(cameraState) && <button type="button" className="translator-camera-selector"
          aria-label={say("Choose an object in the camera", "Pumili ng bagay sa camera")} aria-describedby={cameraHintId}
          aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown"
          disabled={cameraState !== "ready"} onClick={selectTarget} onKeyDown={nudgeFocus}>
          <span aria-hidden="true" className="translator-camera-frame" style={{
            left: crop.left * 100 + "%", top: crop.top * 100 + "%",
            width: crop.size * 100 + "%", height: crop.size * 100 + "%",
          }}/>
          {focus.selected && <span aria-hidden="true" className="translator-camera-target"
            style={{left: focus.x * 100 + "%", top: focus.y * 100 + "%"}}/>}
        </button>}
      </div>}
      <div className="translator-scan-actions translator-capture-actions">
        {cameraState !== "opening" && <Button type="button" className="translator-shutter" icon="camera" disabled={cameraState !== "ready"} onClick={takePhoto}>
          {focus.selected ? say("Scan this object", "Suriin ang bagay na ito") : say("Scan selected area", "Suriin ang nasa frame")}
        </Button>}
        <Button type="button" variant="secondary" onClick={closeCamera}>{say("Close camera", "Isara ang camera")}</Button>
        {cameraState === "ready" && <Button type="button" variant="secondary" icon="upload" onClick={uploadPhoto}>
          {say("Upload photo", "Mag-upload ng larawan")}
        </Button>}
      </div>
      {cameraState !== "opening" && <p id={cameraHintId} role="status">{cameraState === "preview"
        ? say("Starting the camera preview…", "Binubuksan ang preview ng camera…")
        : focus.selected
          ? say("Object selected. Keep it in the frame, then scan.", "Napili na ang bagay. Panatilihin ito sa frame, saka i-scan.")
          : say("Tap the object and keep it inside the frame.", "Pindutin ang bagay at panatilihin ito sa loob ng frame.")}</p>}
      {cameraState === "ready" && <div className="translator-scan-actions translator-frame-sizes" role="group"
        aria-label={say("Frame size", "Laki ng frame")}>
        {[.5, .75].map(size => <Button key={size} type="button" variant="secondary" aria-pressed={focus.size === size}
          onClick={() => setFocus(previous => ({...previous, size}))}>
          {size === .5 ? say("Small frame", "Maliit na frame") : say("Large frame", "Malaking frame")}
        </Button>)}
      </div>}
    </div> : !cameraHelp && (scanState ? <p role="status" className="translator-scan-status"
      data-error={!["preparing", "scanning", "comparing", "downloading", "downloadPaused", "ready", "compareKept", "chooseObject"].includes(scanState)}>
      {messages[scanState]}
    </p> : <div className="translator-photo-directions">
      <p>{referenceMode
        ? say("Point the camera at the label, title, or caption you want to read.", "Itapat ang camera sa label, pamagat, o caption na gusto mong basahin.")
        : say("Open the camera, tap the object on screen, then scan it.", "Buksan ang camera, pindutin ang bagay sa screen, saka i-scan ito.")}</p>
      <p>{say("If the camera doesn’t recognize it, tap Upload photo and choose a clear picture.",
        "Kapag walang nakilala ang camera, pindutin ang Mag-upload ng larawan at pumili ng malinaw na kuha.")}</p>
    </div>)}
    {!cameraOpen && (preview || photoResult) && <div className="translator-object-result">
      {preview && <div className="translator-object-image" style={photoResult?.height ? {
        "--preview-width": Math.min(300, 210 * photoResult.width / photoResult.height) + "px",
      } : undefined}>
        <img src={preview} width={photoResult?.width} height={photoResult?.height} alt={say("Object photo preview", "Preview ng larawan ng bagay")}/>
        {photo && !busy && !referenceMode && <button type="button" className="translator-camera-selector"
          aria-label={say("Select an object in the photo", "Pumili ng bagay sa larawan")}
          disabled={disabled} onClick={selectPhotoObject} />}
        {box && <div className="translator-object-box" aria-hidden="true"
          style={{left: box.left + "%", top: box.top + "%", width: box.width + "%", height: box.height + "%"}}/>}
      </div>}
      {photoResult && <div className="translator-object-options">
        <strong>{scanState === "chooseObject" && !active
          ? say("Which object is in your photo?", "Aling bagay ang nasa larawan mo?")
          : say("Show the name in", "Ipakita ang pangalan sa")}</strong>
        <div className="translator-scan-actions translator-object-languages" role="group" aria-label={say("Object translation language", "Wika ng salin")}>
          {["en", "fil"].map(code => <Button key={code} type="button" variant="secondary"
            aria-pressed={target === code} disabled={disabled || scanState === "chooseObject" && !active}
            onClick={() => onUse(active || photoResult.objects[0], code)}>
            {code === "en" ? "English" : "Tagalog"}
          </Button>)}
        </div>
        <div className="translator-scan-actions" role="group" aria-label={say("Objects found", "Mga nakitang bagay")}>
          {photoResult.objects.map(item => <Button key={item.en} type="button" variant="secondary" disabled={disabled}
            lang={target} aria-pressed={selected === item.en} onClick={() => onUse(item, target)}>{photoObjectName(item, target)}</Button>)}
        </div>
      </div>}
    </div>}
    {!busy && active && <PhotoVocabularyCard item={active} language={language} target={target} grade={grade} disabled={disabled}/>}
    {!cameraOpen && referenceMode && <PhotoReference key={photo?.id} image={photo?.blob} language={language}
      kind={referenceKind} onKindChange={setReferenceKind}/>}
    {!referenceMode && !busy && photo && onlineCheck && <div className="translator-photo-directions">
      <p>{say("This sends the center or the area you tapped to the online model. Keep faces out of the crop.",
        "Ipapadala sa online model ang gitna o ang bahaging pinindot mo. Iwasang isama ang mukha sa kuha.")}</p>
      <Button type="button" variant="secondary" disabled={disabled} onClick={checkOnline}>
        {say("Check this crop online", "Suriin online ang napiling bahagi")}
      </Button>
    </div>}
    {scanState === "downloading" && <Button type="button" variant="secondary" onClick={() => {
      scanRequest.current++;
      setScanState("downloadPaused");
    }}>{say("Stop waiting", "Ihinto ang paghihintay")}</Button>}
    {!referenceMode && !busy && photo && <div className="translator-scan-actions">
      <Button type="button" variant="secondary" icon="letters" disabled={disabled} onClick={()=>{
        stopSpeech();
        setScanState("");
        setPhotoResult(null);
        setReferenceKind("label");
        setReferenceMode(true);
      }}>{say("Read a label or caption", "Basahin ang label o caption")}</Button>
      {["failed", "models_unavailable", "scan_timeout", "camera_model_download", "downloadPaused"].includes(scanState) && <Button type="button" variant="secondary" disabled={disabled}
        onClick={() => scanPhoto(photo.blob, photo.options, photo.compare)}>
        {say("Retry photo", "Suriin ulit ang larawan")}
      </Button>}
      {scanState === "retake" &&
        <Button type="button" variant="secondary" icon="camera" disabled={disabled} onClick={openCamera}>
          {say("Retake photo", "Kunan ulit ng larawan")}
        </Button>}
      {["ready", "chooseObject", "compareEmpty", "empty", "targetEmpty", "scan_timeout", "models_unavailable"].includes(scanState) &&
        <Button type="button" variant="secondary" disabled={disabled} onClick={() => scanPhoto(photo.blob, photo.options, true)}>
          {say("Find similar objects online", "Maghanap ng kahawig na bagay online")}
        </Button>}
    </div>}
  </section>;
}
