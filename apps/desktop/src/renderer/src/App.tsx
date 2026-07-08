import {
  Camera,
  ChevronRight,
  Hash,
  Headphones,
  LogOut,
  MessageCircle,
  Mic,
  MicOff,
  MonitorUp,
  Maximize2,
  PhoneCall,
  PhoneOff,
  Plus,
  Radio,
  ScreenShare,
  Send,
  Settings,
  ShieldCheck,
  RefreshCw,
  Eye,
  EyeOff,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
  X
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import { Track } from "livekit-client";
import type { Room, ScreenShareCaptureOptions, TrackPublication } from "livekit-client";
import type {
  AdminUserSummary,
  ChannelSummary,
  ChatMessage,
  DmThreadSummary,
  InviteCodeSummary,
  PartySummary,
  PresenceState,
  PublicUser
} from "@camp/shared";
import { apiRequest, jsonBody } from "./lib/api";
import {
  API_URL,
  API_URLS,
  LIVEKIT_URLS,
  WS_URL,
  WS_URLS,
  getActiveEndpointIndex,
  getActiveEndpointLabel,
  getActiveLiveKitUrl,
  orderedEndpointIndexes,
  setActiveEndpointIndex
} from "./lib/config";
import { attachRoomListeners, collectParticipants, makeRoom, type MediaParticipant } from "./lib/livekit";

type View =
  | { kind: "channel"; channelId: string }
  | { kind: "dm"; threadId: string }
  | { kind: "settings" };

interface AuthResponse {
  accessToken: string;
  user: PublicUser;
}

interface ServerResponse {
  id: string;
  name: string;
  channels: ChannelSummary[];
  members: PublicUser[];
}

interface LiveKitTokenResponse {
  token: string;
  url: string;
  roomName: string;
}

const tokenStorageKey = "camp.accessToken";
const micDeviceStorageKey = "camp.settings.micDeviceId";
const cameraDeviceStorageKey = "camp.settings.cameraDeviceId";
const speakerDeviceStorageKey = "camp.settings.speakerDeviceId";
const speakerDeviceChangeEvent = "camp:speaker-device-change";
const avatarMaxSourceBytes = 10 * 1024 * 1024;
const avatarTargetSize = 256;
type ScreenShareQuality = "720p" | "1080p" | "1440p";

const screenShareQualities: Record<ScreenShareQuality, { label: string; width: number; height: number; frameRate: number }> = {
  "720p": { label: "720p", width: 1280, height: 720, frameRate: 30 },
  "1080p": { label: "1080p", width: 1920, height: 1080, frameRate: 30 },
  "1440p": { label: "1440p", width: 2560, height: 1440, frameRate: 30 }
};

function preferredDevice(key: string) {
  return localStorage.getItem(key) || undefined;
}

function preferredCaptureOptions(key: string) {
  const deviceId = preferredDevice(key);
  return deviceId ? { deviceId: { exact: deviceId } } : undefined;
}

function microphoneCaptureOptions() {
  return {
    ...(preferredCaptureOptions(micDeviceStorageKey) ?? {}),
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true
  };
}

function screenShareOptions(source: DesktopSourcePreview | undefined, quality: ScreenShareQuality): ScreenShareCaptureOptions {
  const resolution = screenShareQualities[quality];
  return {
    audio: true,
    video: source ? { displaySurface: source.type === "display" ? "monitor" : "window" } : true,
    resolution: { width: resolution.width, height: resolution.height, frameRate: resolution.frameRate },
    selfBrowserSurface: "exclude",
    surfaceSwitching: "include",
    contentHint: "detail"
  };
}

async function ensureAudioPlayback(room: Room) {
  try {
    await room.startAudio();
    logMedia("room audio playback started", { canPlaybackAudio: room.canPlaybackAudio });
  } catch (error) {
    logMedia("room audio playback start failed", { error: captureErrorDetails(error) });
  }
}

function captureErrorDetails(cause: unknown) {
  if (cause instanceof Error) {
    return {
      name: cause.name,
      message: cause.message
    };
  }

  return { message: String(cause) };
}

function logMedia(message: string, details?: unknown) {
  const suffix = details === undefined ? "" : ` ${JSON.stringify(details)}`;
  console.info(`[camp:media] ${message}${suffix}`);
  void window.garageNetDesktop?.logMedia(message, details).catch(() => undefined);
}

async function requestNativeMediaAccess(mediaType: "camera" | "microphone") {
  const result = await window.garageNetDesktop?.requestMediaAccess(mediaType);
  logMedia("native media access result", { mediaType, result });
  return result?.granted ?? true;
}

async function primeMediaPermission(kind: "camera" | "microphone") {
  if (!navigator.mediaDevices?.getUserMedia) return;

  let stream: MediaStream | null = null;
  try {
    stream = await navigator.mediaDevices.getUserMedia(
      kind === "camera" ? { audio: false, video: true } : { audio: true, video: false }
    );
    logMedia("permission media prime completed", {
      kind,
      audioTracks: stream.getAudioTracks().length,
      videoTracks: stream.getVideoTracks().length
    });
  } catch (error) {
    logMedia("permission media prime failed", {
      kind,
      error: captureErrorDetails(error)
    });
  } finally {
    stream?.getTracks().forEach((track) => track.stop());
  }
}

async function fileToAvatarDataUrl(file: File) {
  if (file.size > avatarMaxSourceBytes) {
    throw new Error("Profile picture must be smaller than 10 MB");
  }

  const image = await loadImageFile(file);
  const side = Math.min(image.naturalWidth, image.naturalHeight);
  if (!side) {
    throw new Error("Profile picture could not be decoded");
  }

  const canvas = document.createElement("canvas");
  canvas.width = avatarTargetSize;
  canvas.height = avatarTargetSize;
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("Profile picture could not be resized");
  }

  const sourceX = Math.floor((image.naturalWidth - side) / 2);
  const sourceY = Math.floor((image.naturalHeight - side) / 2);
  context.drawImage(image, sourceX, sourceY, side, side, 0, 0, avatarTargetSize, avatarTargetSize);
  URL.revokeObjectURL(image.src);
  return canvas.toDataURL("image/jpeg", 0.86);
}

function loadImageFile(file: File) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    const url = URL.createObjectURL(file);
    image.onload = () => resolve(image);
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Profile picture could not be opened"));
    };
    image.src = url;
  });
}

function videoElementDetails(element: HTMLVideoElement) {
  return {
    paused: element.paused,
    readyState: element.readyState,
    networkState: element.networkState,
    videoWidth: element.videoWidth,
    videoHeight: element.videoHeight,
    clientWidth: element.clientWidth,
    clientHeight: element.clientHeight,
    hasSrcObject: Boolean(element.srcObject)
  };
}

type PermissionTab = "devices" | "permissions" | "connection" | "account" | "admin";
type PermissionKind = "camera" | "microphone" | "screen";

export default function App() {
  const [token, setToken] = useState(() => localStorage.getItem(tokenStorageKey));
  const [currentUser, setCurrentUser] = useState<PublicUser | null>(null);
  const [serverName, setServerName] = useState("Camp");
  const [channels, setChannels] = useState<ChannelSummary[]>([]);
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [dmThreads, setDmThreads] = useState<DmThreadSummary[]>([]);
  const [view, setView] = useState<View>({ kind: "channel", channelId: "" });
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [socketState, setSocketState] = useState<"offline" | "connecting" | "online">("offline");
  const [typingUserIds, setTypingUserIds] = useState<string[]>([]);
  const [party, setParty] = useState<PartySummary | null>(null);
  const [partyPanelOpen, setPartyPanelOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [activeRoom, setActiveRoom] = useState<Room | null>(null);
  const [activeRoomName, setActiveRoomName] = useState<string | null>(null);
  const [mediaParticipants, setMediaParticipants] = useState<MediaParticipant[]>([]);
  const [muted, setMuted] = useState(false);
  const [deafened, setDeafened] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [screenShareOn, setScreenShareOn] = useState(false);
  const socketRef = useRef<Socket | null>(null);
  const [shareSources, setShareSources] = useState<DesktopSourcePreview[]>([]);
  const [sharePickerOpen, setSharePickerOpen] = useState(false);
  const [shareLoading, setShareLoading] = useState(false);
  const [sharePermissionBlocked, setSharePermissionBlocked] = useState(false);
  const [shareQuality, setShareQuality] = useState<ScreenShareQuality>("1080p");
  const [focusedMediaParticipantId, setFocusedMediaParticipantId] = useState<string | null>(null);

  useEffect(() => {
    logMedia("desktop bridge status", {
      available: Boolean(window.garageNetDesktop),
      methods: window.garageNetDesktop ? Object.keys(window.garageNetDesktop).sort() : []
    });
  }, []);

  const textChannels = useMemo(() => channels.filter((channel) => channel.type === "text"), [channels]);
  const voiceChannels = useMemo(() => channels.filter((channel) => channel.type === "voice"), [channels]);
  const selectedChannel = view.kind === "channel" ? channels.find((channel) => channel.id === view.channelId) : null;
  const selectedDm = view.kind === "dm" ? dmThreads.find((thread) => thread.id === view.threadId) : null;
  const onlineUsers = useMemo(() => users.filter((user) => user.status !== "offline"), [users]);
  const activeVoiceUsers = useMemo(() => users.filter((user) => user.inVoice || user.inParty), [users]);
  const focusedMediaParticipant = useMemo(
    () => mediaParticipants.find((participant) => participant.id === focusedMediaParticipantId && participant.screenTrackSid) ?? null,
    [focusedMediaParticipantId, mediaParticipants]
  );

  const loadBootstrap = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);

    try {
      const [me, server, dms] = await Promise.all([
        apiRequest<{ user: PublicUser }>("/me", { token }),
        apiRequest<ServerResponse>("/server", { token }),
        apiRequest<{ threads: DmThreadSummary[] }>("/dms", { token })
      ]);

      setCurrentUser(me.user);
      setServerName(server.name);
      setChannels(server.channels);
      setUsers(server.members);
      setDmThreads(dms.threads);

      const firstText = server.channels.find((channel) => channel.type === "text");
      setView((previous) => {
        if (previous.kind === "channel" && previous.channelId) return previous;
        return firstText ? { kind: "channel", channelId: firstText.id } : previous;
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load Camp");
      localStorage.removeItem(tokenStorageKey);
      setToken(null);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

  useEffect(() => {
    if (!token) return;

    setSocketState("connecting");
    let disposed = false;
    let activeSocket: Socket | null = null;

    const bindSocket = (socket: Socket, endpointIndex: number, attemptNext: () => void) => {
      let connected = false;

      socket.on("connect", () => {
        connected = true;
        setActiveEndpointIndex(endpointIndex);
        setSocketState("online");
      });
      socket.on("disconnect", () => setSocketState("offline"));
      socket.on("connect_error", (cause) => {
        setSocketState("offline");
        if (!connected) {
          socket.disconnect();
          attemptNext();
          return;
        }
        setError(cause.message);
      });

      socket.on("message:new", (message: ChatMessage) => {
        setMessages((previous) => appendMessage(previous, message));
      });

      socket.on("dm:new", (message: ChatMessage) => {
        setMessages((previous) => appendMessage(previous, message));
        void refreshDms(token, setDmThreads);
      });

      socket.on("presence:changed", (presence: PresenceState) => {
        setUsers((previous) =>
          previous.map((user) =>
            user.id === presence.userId
              ? { ...user, status: presence.status, inVoice: presence.inVoice, inParty: presence.inParty }
              : user
          )
        );
      });

      socket.on("user:updated", (user: PublicUser) => {
        applyUserUpdate(user);
      });

      socket.on("typing:changed", (event: { userId: string; isTyping: boolean }) => {
        setTypingUserIds((previous) =>
          event.isTyping
            ? Array.from(new Set([...previous, event.userId]))
            : previous.filter((userId) => userId !== event.userId)
        );
      });

      socket.on("party:created", (nextParty: PartySummary) => {
        if (nextParty.participantIds.includes(currentUser?.id ?? "") || nextParty.invitedUserIds.includes(currentUser?.id ?? "")) {
          setParty(nextParty);
        }
      });

      socket.on("party:invited", (payload: { party: PartySummary; userId?: string; userIds?: string[] }) => {
        const id = currentUser?.id;
        if (id && (payload.userId === id || payload.userIds?.includes(id) || payload.party.invitedUserIds.includes(id))) {
          setParty(payload.party);
          setPartyPanelOpen(true);
        }
      });

      socket.on("party:joined", (payload: { party: PartySummary }) => setParty(payload.party));
      socket.on("party:left", (payload: { party?: PartySummary | null }) => setParty(payload.party ?? null));
    };

    const endpointIndexes = orderedEndpointIndexes();
    const connectAt = (attemptIndex: number) => {
      if (disposed) return;
      const endpointIndex = endpointIndexes[attemptIndex];
      if (endpointIndex === undefined) return;
      const wsUrl = WS_URLS[endpointIndex];
      if (!wsUrl) return;

      const socket = io(wsUrl, {
        transports: ["websocket"],
        auth: { token }
      });

      activeSocket = socket;
      socketRef.current = socket;
      bindSocket(socket, endpointIndex, () => {
        if (disposed) return;
        if (attemptIndex + 1 >= endpointIndexes.length) {
          setError("Unable to connect to Camp realtime.");
          return;
        }
        connectAt(attemptIndex + 1);
      });
    };

    connectAt(0);

    return () => {
      disposed = true;
      activeSocket?.disconnect();
      socketRef.current = null;
      setSocketState("offline");
    };
  }, [currentUser?.id, token]);

  useEffect(() => {
    if (!token) return;
    setTypingUserIds([]);

    if (view.kind === "channel" && view.channelId) {
      socketRef.current?.emit("channel:join", view.channelId);
      void apiRequest<{ messages: ChatMessage[] }>(`/channels/${view.channelId}/messages`, { token }).then((data) =>
        setMessages(data.messages)
      );

      return () => {
        socketRef.current?.emit("channel:leave", view.channelId);
      };
    }

    if (view.kind === "dm") {
      socketRef.current?.emit("dm:join", view.threadId);
      void apiRequest<{ messages: ChatMessage[] }>(`/dms/${view.threadId}/messages`, { token }).then((data) =>
        setMessages(data.messages)
      );
    }
  }, [token, view]);

  useEffect(() => {
    if (!activeRoom) {
      setMediaParticipants([]);
      return;
    }

    const onChange = () => {
      const nextParticipants = collectParticipants(activeRoom);
      setMediaParticipants(nextParticipants);
      if (focusedMediaParticipantId && !nextParticipants.some((participant) => participant.id === focusedMediaParticipantId && participant.screenTrackSid)) {
        setFocusedMediaParticipantId(null);
      }
      const localParticipant = nextParticipants.find((participant) => participant.isLocal);
      setCameraOn(Boolean(localParticipant?.cameraTrackSid));
      setScreenShareOn(Boolean(localParticipant?.screenTrackSid));
      void ensureAudioPlayback(activeRoom);
    };
    onChange();
    return attachRoomListeners(activeRoom, onChange);
  }, [activeRoom, focusedMediaParticipantId]);

  async function handleAuth(mode: "login" | "register", payload: { username: string; password: string; displayName?: string; inviteCode?: string }) {
    setError(null);
    const result = await apiRequest<AuthResponse>(`/auth/${mode}`, {
      method: "POST",
      body: jsonBody(payload)
    });

    localStorage.setItem(tokenStorageKey, result.accessToken);
    setToken(result.accessToken);
    setCurrentUser(result.user);
  }

  async function logout() {
    if (token) {
      await apiRequest("/auth/logout", { method: "POST", token }).catch(() => undefined);
    }
    localStorage.removeItem(tokenStorageKey);
    setToken(null);
    setCurrentUser(null);
    await leaveRoom();
  }

  function applyUserUpdate(user: PublicUser) {
    setCurrentUser((previous) => (previous?.id === user.id ? user : previous));
    setUsers((previous) => previous.map((existing) => (existing.id === user.id ? user : existing)));
    setMessages((previous) =>
      previous.map((message) => (message.author.id === user.id ? { ...message, author: user } : message))
    );
    setDmThreads((previous) =>
      previous.map((thread) => ({
        ...thread,
        participants: thread.participants.map((participant) => (participant.id === user.id ? user : participant)),
        lastMessage: thread.lastMessage?.author.id === user.id ? { ...thread.lastMessage, author: user } : thread.lastMessage
      }))
    );
  }

  function updateCurrentUser(result: AuthResponse) {
    localStorage.setItem(tokenStorageKey, result.accessToken);
    setToken(result.accessToken);
    applyUserUpdate(result.user);
  }

  async function sendMessage() {
    const content = draft.trim();
    if (!content || !token) return;
    setDraft("");

    if (view.kind === "channel") {
      socketRef.current?.emit("message:send", { channelId: view.channelId, content }, (ack: { ok: boolean; error?: string }) => {
        if (!ack.ok) setError(ack.error ?? "Unable to send message");
      });
    }

    if (view.kind === "dm") {
      socketRef.current?.emit("dm:send", { dmThreadId: view.threadId, content }, (ack: { ok: boolean; error?: string }) => {
        if (!ack.ok) setError(ack.error ?? "Unable to send DM");
      });
    }
  }

  async function openDm(userId: string) {
    if (!token) return;
    const response = await apiRequest<{ thread: DmThreadSummary }>(`/dms/${userId}`, {
      method: "POST",
      token
    });
    setDmThreads((previous) => upsertThread(previous, response.thread));
    setView({ kind: "dm", threadId: response.thread.id });
  }

  async function joinVoiceChannel(channelId: string) {
    await connectLiveKitRoom(`voice:${channelId}`, "voice");
  }

  async function joinParty(nextParty = party) {
    if (!nextParty) return;
    socketRef.current?.emit("party:join", { partyId: nextParty.id });
    await connectLiveKitRoom(nextParty.roomName, "party");
  }

  async function createParty(invitedUserIds: string[]) {
    socketRef.current?.emit("party:create", { userIds: invitedUserIds }, async (ack: { ok: boolean; party?: PartySummary; error?: string }) => {
      if (!ack.ok || !ack.party) {
        setError(ack.error ?? "Unable to create party");
        return;
      }
      setParty(ack.party);
      setPartyPanelOpen(true);
      await joinParty(ack.party);
    });
  }

  async function connectLiveKitRoom(roomName: string, kind: "voice" | "party" | "dmcall") {
    if (!token) return;
    await leaveRoom();
    setError(null);

    const response = await apiRequest<LiveKitTokenResponse>("/livekit/token", {
      method: "POST",
      token,
      body: jsonBody({ roomName, kind })
    });

    const room = makeRoom();
    await room.connect(getActiveLiveKitUrl(response.url), response.token);
    await ensureAudioPlayback(room);
    let microphoneEnabled = false;
    try {
      const microphoneGranted = await requestNativeMediaAccess("microphone");
      if (!microphoneGranted) {
        throw new Error("Microphone permission was denied.");
      }
      await room.localParticipant.setMicrophoneEnabled(true, microphoneCaptureOptions());
      microphoneEnabled = true;
    } catch (cause) {
      logMedia("microphone enable on join failed", {
        error: captureErrorDetails(cause),
        statuses: await window.garageNetDesktop?.getMediaPermissionStatuses()
      });
    }

    setActiveRoom(room);
    setActiveRoomName(roomName);
    setMuted(!microphoneEnabled);
    setDeafened(false);
    if (!microphoneEnabled) {
      setError("Joined with microphone muted. Enable Camp in macOS Microphone settings to talk.");
    }
    socketRef.current?.emit("presence:update", {
      inVoice: kind === "voice",
      inParty: kind === "party",
      voiceRoomName: kind === "voice" ? roomName : null,
      partyId: kind === "party" ? roomName.replace("party:", "") : null
    });
  }

  async function leaveRoom() {
    if (activeRoom) {
      await Promise.allSettled([
        activeRoom.localParticipant.setCameraEnabled(false),
        activeRoom.localParticipant.setScreenShareEnabled(false),
        activeRoom.localParticipant.setMicrophoneEnabled(false)
      ]);
      activeRoom.disconnect();
    }
    setActiveRoom(null);
    setActiveRoomName(null);
    setMediaParticipants([]);
    setCameraOn(false);
    setScreenShareOn(false);
    socketRef.current?.emit("presence:update", {
      inVoice: false,
      inParty: false,
      voiceRoomName: null,
      partyId: null
    });
  }

  async function toggleMute() {
    if (!activeRoom) {
      setMuted((value) => !value);
      return;
    }
    const nextMuted = !muted;
    await activeRoom.localParticipant.setMicrophoneEnabled(!nextMuted, microphoneCaptureOptions());
    setMuted(nextMuted);
  }

  function toggleDeafen() {
    setDeafened((value) => !value);
  }

  async function toggleCamera() {
    if (!activeRoom) return;
    const next = !cameraOn;
    setError(null);
    try {
      logMedia("camera toggle requested", {
        next,
        deviceId: preferredDevice(cameraDeviceStorageKey) ? "preferred" : "system-default",
        statuses: await window.garageNetDesktop?.getMediaPermissionStatuses()
      });
      if (next) {
        const cameraGranted = await requestNativeMediaAccess("camera");
        if (!cameraGranted) {
          throw new Error("Camera permission was denied.");
        }
      }
      await activeRoom.localParticipant.setCameraEnabled(next, preferredCaptureOptions(cameraDeviceStorageKey));
      setCameraOn(next);
      setMediaParticipants(collectParticipants(activeRoom));
      logMedia("camera toggle completed", { next });
    } catch (cause) {
      setCameraOn(false);
      setMediaParticipants(collectParticipants(activeRoom));
      logMedia("camera toggle failed", {
        error: captureErrorDetails(cause),
        statuses: await window.garageNetDesktop?.getMediaPermissionStatuses()
      });
      setError(cause instanceof Error ? cause.message : "Unable to start camera");
    }
  }

  async function toggleScreenShare() {
    if (!activeRoom) return;
    if (screenShareOn) {
      await activeRoom.localParticipant.setScreenShareEnabled(false);
      setScreenShareOn(false);
      setMediaParticipants(collectParticipants(activeRoom));
      return;
    }

    if (!window.garageNetDesktop) {
      await startScreenShare();
      return;
    }

    setShareLoading(true);
    setError(null);
    setSharePermissionBlocked(false);
    try {
      const permission = await window.garageNetDesktop.getScreenPermissionStatus();
      logMedia("share picker requested", {
        screenPermission: permission,
        statuses: await window.garageNetDesktop.getMediaPermissionStatuses()
      });
      if (permission === "denied" || permission === "restricted") {
        setSharePermissionBlocked(true);
        await window.garageNetDesktop.openScreenPermissionSettings();
        return;
      }

      const sources = await window.garageNetDesktop.getDesktopSources();
      logMedia("share sources loaded", {
        displays: sources.filter((source) => source.type === "display").length,
        windows: sources.filter((source) => source.type === "window").length
      });
      if (sources.length === 0) {
        setSharePermissionBlocked(true);
        return;
      }

      setShareSources(sources);
      setSharePickerOpen(true);
    } catch (cause) {
      logMedia("share picker failed", {
        error: captureErrorDetails(cause),
        statuses: await window.garageNetDesktop?.getMediaPermissionStatuses()
      });
      setError(cause instanceof Error ? cause.message : "Unable to load share sources");
    } finally {
      setShareLoading(false);
    }
  }

  async function startScreenShare(source?: DesktopSourcePreview) {
    if (!activeRoom) return;
    setError(null);
    try {
      if (source && window.garageNetDesktop) {
        await window.garageNetDesktop.selectDesktopSource(source.id);
      }
      logMedia("screen share start requested", {
        source: source ? { id: source.id, name: source.name, type: source.type } : null,
        statuses: await window.garageNetDesktop?.getMediaPermissionStatuses()
      });
      await activeRoom.localParticipant.setScreenShareEnabled(true, screenShareOptions(source, shareQuality));
      setScreenShareOn(true);
      setSharePickerOpen(false);
      setSharePermissionBlocked(false);
      setMediaParticipants(collectParticipants(activeRoom));
      logMedia("screen share start completed", { sourceType: source?.type ?? "browser-default", quality: shareQuality });
    } catch (cause) {
      logMedia("screen share start failed", {
        error: captureErrorDetails(cause),
        statuses: await window.garageNetDesktop?.getMediaPermissionStatuses()
      });
      if (window.garageNetDesktop) {
        const permission = await window.garageNetDesktop.getScreenPermissionStatus();
        if (permission === "denied" || permission === "restricted") {
          setSharePermissionBlocked(true);
          await window.garageNetDesktop.openScreenPermissionSettings();
          return;
        }
      }

      setError(cause instanceof Error ? cause.message : "Unable to start screen share");
    }
  }

  if (!token || !currentUser) {
    return <AuthScreen error={error} loading={loading} onSubmit={handleAuth} />;
  }

  return (
    <div className="flex h-screen overflow-hidden bg-garage-950 text-garage-50">
      <aside className="flex w-72 shrink-0 flex-col border-r border-white/[0.08] bg-garage-900">
        <div className="flex h-16 items-center gap-3 border-b border-white/[0.08] px-4">
          <div className="grid h-10 w-10 place-items-center rounded bg-signal-blue/15 text-signal-blue">
            <Radio size={22} />
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-base font-semibold">{serverName}</h1>
            <p className="text-xs text-garage-300">Private friend net</p>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4">
          <SidebarSection title="Text Channels">
            {textChannels.map((channel) => (
              <ChannelButton
                key={channel.id}
                active={view.kind === "channel" && view.channelId === channel.id}
                icon={<Hash size={16} />}
                label={channel.name}
                onClick={() => setView({ kind: "channel", channelId: channel.id })}
              />
            ))}
          </SidebarSection>

          <SidebarSection title="Voice Channels">
            {voiceChannels.map((channel) => (
              <ChannelButton
                key={channel.id}
                active={activeRoomName === `voice:${channel.id}`}
                icon={<Volume2 size={16} />}
                label={channel.name}
                onClick={() => void joinVoiceChannel(channel.id)}
              />
            ))}
          </SidebarSection>

          <SidebarSection title="Direct Messages">
            {dmThreads.map((thread) => {
              const other = thread.participants.find((participant) => participant.id !== currentUser.id);
              return (
                <ChannelButton
                  key={thread.id}
                  active={view.kind === "dm" && view.threadId === thread.id}
                  icon={<MessageCircle size={16} />}
                  label={other?.displayName || other?.username || "DM"}
                  onClick={() => setView({ kind: "dm", threadId: thread.id })}
                />
              );
            })}
          </SidebarSection>
        </nav>

        <div className="border-t border-white/[0.08] p-3">
          <VoiceStatus roomName={activeRoomName} muted={muted} deafened={deafened} onLeave={() => void leaveRoom()} />
          <div className="mt-3 flex items-center gap-2 rounded bg-garage-850 p-2">
            <UserAvatar user={currentUser} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{currentUser.displayName || currentUser.username}</p>
              <p className="truncate text-xs text-signal-green">online <span className="font-mono text-garage-400">#{currentUser.friendCode}</span></p>
            </div>
            <IconButton title={muted ? "Unmute" : "Mute"} active={muted} onClick={() => void toggleMute()}>
              {muted ? <MicOff size={17} /> : <Mic size={17} />}
            </IconButton>
            <IconButton title={deafened ? "Undeafen" : "Deafen"} active={deafened} onClick={toggleDeafen}>
              {deafened ? <VolumeX size={17} /> : <Headphones size={17} />}
            </IconButton>
            <IconButton title="Settings" onClick={() => setSettingsOpen(true)}>
              <Settings size={17} />
            </IconButton>
          </div>
        </div>
      </aside>

      <main className="flex min-w-0 flex-1 flex-col bg-garage-950">
        <header className="flex h-16 shrink-0 items-center justify-between border-b border-white/[0.08] px-5">
          <div className="flex min-w-0 items-center gap-3">
            {view.kind === "channel" ? <Hash className="text-garage-300" size={20} /> : <MessageCircle className="text-garage-300" size={20} />}
            <div className="min-w-0">
              <h2 className="truncate text-base font-semibold">
                {view.kind === "channel" ? selectedChannel?.name ?? "Channel" : dmTitle(selectedDm ?? undefined, currentUser.id)}
              </h2>
              <p className="text-xs text-garage-300">
                {socketState === "online" ? "Realtime connected" : socketState === "connecting" ? "Connecting" : "Offline"}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button className="btn-secondary" onClick={() => setPartyPanelOpen(true)}>
              <UserPlus size={16} />
              Party
            </button>
            <button className="btn-secondary" onClick={() => setSettingsOpen(true)}>
              <Settings size={16} />
              Settings
            </button>
          </div>
        </header>

        <div className="flex min-h-0 flex-1">
          <section className="flex min-w-0 flex-1 flex-col">
            {error ? <div className="mx-5 mt-4 rounded border border-signal-red/30 bg-signal-red/10 px-3 py-2 text-sm text-signal-red">{error}</div> : null}
            {focusedMediaParticipant ? (
              <MediaFocusStage participant={focusedMediaParticipant} deafened={deafened} onClose={() => setFocusedMediaParticipantId(null)} />
            ) : (
              <MessageList messages={messages} typingUserIds={typingUserIds} users={users} currentUserId={currentUser.id} />
            )}
            {view.kind === "settings" || focusedMediaParticipant ? null : (
              <MessageComposer
                draft={draft}
                placeholder={view.kind === "channel" ? `Message #${selectedChannel?.name ?? "channel"}` : "Message DM"}
                onDraftChange={setDraft}
                onSend={() => void sendMessage()}
              />
            )}
          </section>

          <aside className="flex w-80 shrink-0 flex-col border-l border-white/[0.08] bg-garage-900/70">
            <PresencePanel users={users} onlineUsers={onlineUsers} activeVoiceUsers={activeVoiceUsers} currentUserId={currentUser.id} onOpenDm={(id) => void openDm(id)} />
            <MediaPanel
              roomName={activeRoomName}
              participants={mediaParticipants}
              cameraOn={cameraOn}
              screenShareOn={screenShareOn}
              shareLoading={shareLoading}
              deafened={deafened}
              shareQuality={shareQuality}
              onShareQualityChange={setShareQuality}
              onCamera={() => void toggleCamera()}
              onScreenShare={() => void toggleScreenShare()}
              onLeave={() => void leaveRoom()}
              onFocusParticipant={setFocusedMediaParticipantId}
            />
          </aside>
        </div>
      </main>

      {partyPanelOpen ? (
        <PartyPanel
          users={users.filter((user) => user.id !== currentUser.id)}
          party={party}
          onClose={() => setPartyPanelOpen(false)}
          onCreate={(ids) => void createParty(ids)}
          onJoin={() => void joinParty()}
        />
      ) : null}

      {sharePickerOpen ? (
        <ShareSourcePanel
          sources={shareSources}
          shareQuality={shareQuality}
          onShareQualityChange={setShareQuality}
          onClose={() => setSharePickerOpen(false)}
          onSelect={(source) => void startScreenShare(source)}
        />
      ) : null}
      {sharePermissionBlocked ? (
        <ScreenPermissionPanel
          onClose={() => setSharePermissionBlocked(false)}
          onOpenSettings={() => void window.garageNetDesktop?.openScreenPermissionSettings()}
        />
      ) : null}

      {settingsOpen ? (
        <SettingsPanel
          apiUrl={API_URLS[getActiveEndpointIndex()] ?? API_URL}
          wsUrl={WS_URLS[getActiveEndpointIndex()] ?? WS_URL}
          liveKitUrl={LIVEKIT_URLS[getActiveEndpointIndex()] ?? null}
          socketState={socketState}
          token={token}
          currentUser={currentUser}
          liveKitStatus={activeRoom ? String(activeRoom.state) : "not connected"}
          onClose={() => setSettingsOpen(false)}
          onLogout={() => void logout()}
          onUserUpdated={updateCurrentUser}
        />
      ) : null}
    </div>
  );
}

function AuthScreen(props: {
  error: string | null;
  loading: boolean;
  onSubmit: (mode: "login" | "register", payload: { username: string; password: string; displayName?: string; inviteCode?: string }) => Promise<void>;
}) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("password");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setLocalError(null);

    if (mode === "register" && password !== confirmPassword) {
      setLocalError("Passwords do not match");
      setBusy(false);
      return;
    }

    if (mode === "register" && !inviteCode.trim()) {
      setLocalError("Invite code is required");
      setBusy(false);
      return;
    }

    try {
      await props.onSubmit(mode, {
        username,
        password,
        displayName: displayName || username,
        inviteCode: mode === "register" ? inviteCode : undefined
      });
    } catch (cause) {
      setLocalError(cause instanceof Error ? cause.message : "Authentication failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-garage-950 px-5 text-garage-50">
      <form className="w-full max-w-md rounded-lg border border-white/10 bg-garage-900 p-6 shadow-2xl shadow-black/30" onSubmit={submit}>
        <div className="mb-6 flex items-center gap-3">
          <div className="grid h-11 w-11 place-items-center rounded bg-signal-blue/15 text-signal-blue">
            <Radio size={24} />
          </div>
          <div>
            <h1 className="text-2xl font-semibold">Camp</h1>
            <p className="text-sm text-garage-300">Sign in to the private server</p>
          </div>
        </div>
        <div className="mb-5 grid grid-cols-2 rounded bg-garage-850 p-1">
          <button type="button" className={mode === "login" ? "segmented-active" : "segmented"} onClick={() => setMode("login")}>
            Login
          </button>
          <button type="button" className={mode === "register" ? "segmented-active" : "segmented"} onClick={() => setMode("register")}>
            Register
          </button>
        </div>
        <label className="field-label">
          Username
          <input className="field-input" value={username} onChange={(event) => setUsername(event.target.value)} />
        </label>
        {mode === "register" ? (
          <label className="field-label">
            Display name
            <input className="field-input" value={displayName} onChange={(event) => setDisplayName(event.target.value)} />
          </label>
        ) : null}
        {mode === "register" ? (
          <label className="field-label">
            Invite code
            <input
              className="field-input font-mono uppercase"
              value={inviteCode}
              onChange={(event) => setInviteCode(event.target.value.toUpperCase())}
              autoCapitalize="characters"
            />
          </label>
        ) : null}
        <label className="field-label">
          Password
          <span className="password-field">
            <input
              className="field-input pr-11"
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            <button
              aria-label={showPassword ? "Hide password" : "Show password"}
              className="password-toggle"
              type="button"
              onClick={() => setShowPassword((value) => !value)}
            >
              {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
            </button>
          </span>
        </label>
        {mode === "register" ? (
          <label className="field-label">
            Confirm password
            <input
              className="field-input"
              type={showPassword ? "text" : "password"}
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
            />
          </label>
        ) : null}
        {props.error || localError ? <p className="mb-4 rounded bg-signal-red/10 px-3 py-2 text-sm text-signal-red">{props.error || localError}</p> : null}
        <button className="btn-primary w-full justify-center" disabled={busy || props.loading}>
          {busy ? "Working..." : mode === "login" ? "Login" : "Create account"}
        </button>
      </form>
    </main>
  );
}

function SidebarSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-5">
      <h3 className="mb-2 px-2 text-xs font-semibold uppercase tracking-wide text-garage-300">{title}</h3>
      <div className="space-y-1">{children}</div>
    </section>
  );
}

function ChannelButton({ active, icon, label, onClick }: { active: boolean; icon: React.ReactNode; label: string; onClick: () => void }) {
  return (
    <button className={`nav-row ${active ? "nav-row-active" : ""}`} onClick={onClick}>
      {icon}
      <span className="truncate">{label}</span>
    </button>
  );
}

function MessageList({
  messages,
  typingUserIds,
  users,
  currentUserId
}: {
  messages: ChatMessage[];
  typingUserIds: string[];
  users: PublicUser[];
  currentUserId: string;
}) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
      <div className="mx-auto max-w-4xl space-y-4">
        {messages.length === 0 ? (
          <div className="rounded-lg border border-white/[0.08] bg-garage-900/60 p-6 text-center text-garage-300">
            <MessageCircle className="mx-auto mb-3 text-garage-400" />
            No messages yet. Start the thread.
          </div>
        ) : (
          messages.map((message) => (
            <article key={message.id} className="message-row">
              <UserAvatar user={message.author} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-2">
                  <span className="font-medium text-garage-50">{message.author.displayName || message.author.username}</span>
                  <span className="font-mono text-xs text-garage-400">#{message.author.friendCode}</span>
                  {message.author.id === currentUserId ? <span className="text-xs text-signal-blue">you</span> : null}
                  <time className="text-xs text-garage-400">{formatTime(message.createdAt)}</time>
                </div>
                <p className="whitespace-pre-wrap break-words text-sm leading-6 text-garage-100">{message.content}</p>
              </div>
            </article>
          ))
        )}
        {typingUserIds.length > 0 ? (
          <p className="text-xs text-garage-300">
            {typingUserIds
              .map((id) => users.find((user) => user.id === id)?.displayName || users.find((user) => user.id === id)?.username)
              .filter(Boolean)
              .join(", ")}{" "}
            typing
          </p>
        ) : null}
      </div>
    </div>
  );
}

function MessageComposer({
  draft,
  placeholder,
  onDraftChange,
  onSend
}: {
  draft: string;
  placeholder: string;
  onDraftChange: (value: string) => void;
  onSend: () => void;
}) {
  return (
    <div className="border-t border-white/[0.08] p-4">
      <div className="mx-auto flex max-w-4xl items-end gap-2 rounded-lg border border-white/[0.08] bg-garage-900 p-2">
        <textarea
          className="max-h-36 min-h-11 flex-1 resize-none bg-transparent px-2 py-2 text-sm text-garage-50 outline-none placeholder:text-garage-400"
          placeholder={placeholder}
          value={draft}
          onChange={(event) => onDraftChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              onSend();
            }
          }}
        />
        <button className="icon-primary" title="Send" onClick={onSend}>
          <Send size={18} />
        </button>
      </div>
    </div>
  );
}

function PresencePanel({
  users,
  onlineUsers,
  activeVoiceUsers,
  currentUserId,
  onOpenDm
}: {
  users: PublicUser[];
  onlineUsers: PublicUser[];
  activeVoiceUsers: PublicUser[];
  currentUserId: string;
  onOpenDm: (id: string) => void;
}) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-4">
      <PanelTitle icon={<Users size={16} />} label={`Online ${onlineUsers.length}/${users.length}`} />
      <div className="mt-3 space-y-2">
        {users.map((user) => (
          <button key={user.id} className="user-row" disabled={user.id === currentUserId} onClick={() => onOpenDm(user.id)}>
            <UserAvatar user={user} />
            <span className="min-w-0 flex-1 truncate text-left text-sm">
              {user.displayName || user.username}
              <span className="ml-1 font-mono text-xs text-garage-400">#{user.friendCode}</span>
            </span>
            <span className={user.status === "offline" ? "status-dot offline" : "status-dot"} />
          </button>
        ))}
      </div>
      <PanelTitle icon={<PhoneCall size={16} />} label="Voice / Party" className="mt-6" />
      <div className="mt-3 space-y-2">
        {activeVoiceUsers.length === 0 ? <p className="text-sm text-garage-400">Nobody is in voice yet.</p> : null}
        {activeVoiceUsers.map((user) => (
          <div key={user.id} className="user-row">
            <UserAvatar user={user} />
            <span className="min-w-0 flex-1 truncate text-sm">
              {user.displayName || user.username}
              <span className="ml-1 font-mono text-xs text-garage-400">#{user.friendCode}</span>
            </span>
            <Radio size={14} className={user.inParty ? "text-signal-blue" : "text-signal-green"} />
          </div>
        ))}
      </div>
    </div>
  );
}

function MediaPanel({
  roomName,
  participants,
  cameraOn,
  screenShareOn,
  shareLoading,
  deafened,
  shareQuality,
  onShareQualityChange,
  onCamera,
  onScreenShare,
  onLeave,
  onFocusParticipant
}: {
  roomName: string | null;
  participants: MediaParticipant[];
  cameraOn: boolean;
  screenShareOn: boolean;
  shareLoading: boolean;
  deafened: boolean;
  shareQuality: ScreenShareQuality;
  onShareQualityChange: (quality: ScreenShareQuality) => void;
  onCamera: () => void;
  onScreenShare: () => void;
  onLeave: () => void;
  onFocusParticipant: (participantId: string) => void;
}) {
  if (!roomName) {
    return (
      <div className="border-t border-white/[0.08] p-4">
        <PanelTitle icon={<MonitorUp size={16} />} label="Media" />
        <p className="mt-3 text-sm text-garage-400">Join a voice channel or party to start audio, video, or screen share.</p>
      </div>
    );
  }

  const focusedShare = participants.find((participant) => participant.screenTrackSid);
  const secondaryParticipants = focusedShare ? participants.filter((participant) => participant.id !== focusedShare.id) : participants;

  return (
    <div className="border-t border-white/[0.08] p-4">
      <PanelTitle icon={<MonitorUp size={16} />} label="Media" />
      <p className="mt-1 truncate text-xs text-garage-400">
        {roomName} · {participants.length} connected
      </p>

      {focusedShare ? (
        <div className="mt-3">
          <VideoTile
            participant={focusedShare}
            deafened={deafened}
            focus
            onFocus={focusedShare.screenTrackSid ? () => onFocusParticipant(focusedShare.id) : undefined}
          />
        </div>
      ) : null}

      <div className="mt-3 grid grid-cols-2 gap-2">
        {secondaryParticipants.map((participant) => (
          <VideoTile
            key={participant.id}
            participant={participant}
            deafened={deafened}
            onFocus={participant.screenTrackSid ? () => onFocusParticipant(participant.id) : undefined}
          />
        ))}
      </div>
      <div className="mt-3 flex items-center gap-1 rounded border border-white/[0.08] bg-garage-950/55 p-1" aria-label="Screen share quality">
        {(Object.keys(screenShareQualities) as ScreenShareQuality[]).map((quality) => (
          <button
            key={quality}
            className={shareQuality === quality ? "share-quality-button active" : "share-quality-button"}
            type="button"
            onClick={() => onShareQualityChange(quality)}
          >
            {screenShareQualities[quality].label}
          </button>
        ))}
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2">
        <button className={cameraOn ? "media-button active" : "media-button"} onClick={onCamera}>
          <Camera size={16} />
          {cameraOn ? "Camera on" : "Camera"}
        </button>
        <button className={screenShareOn ? "media-button active" : "media-button"} disabled={shareLoading} onClick={onScreenShare}>
          <ScreenShare size={16} />
          {shareLoading ? "Loading" : screenShareOn ? "Stop share" : "Share"}
        </button>
        <button className="media-button danger" onClick={onLeave}>
          <PhoneOff size={16} />
          Leave
        </button>
      </div>
    </div>
  );
}

function MediaFocusStage({ participant, deafened, onClose }: { participant: MediaParticipant; deafened: boolean; onClose: () => void }) {
  return (
    <div className="media-focus-stage">
      <div className="media-focus-toolbar">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-garage-100">
            {participant.isLocal ? "Your screen" : `${participant.name}'s screen`}
          </p>
        </div>
        <button className="btn-secondary" type="button" onClick={onClose}>
          <X size={16} />
          Close
        </button>
      </div>
      <VideoTile participant={participant} deafened={deafened} focus stage playAudio={false} />
    </div>
  );
}

function VideoTile({
  participant,
  deafened,
  focus = false,
  stage = false,
  playAudio = true,
  onFocus
}: {
  participant: MediaParticipant;
  deafened: boolean;
  focus?: boolean;
  stage?: boolean;
  playAudio?: boolean;
  onFocus?: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [speakerDeviceId, setSpeakerDeviceId] = useState(() => preferredDevice(speakerDeviceStorageKey) ?? "");
  const [volume, setVolume] = useState(100);
  const trackSid = participant.screenTrackSid ?? participant.cameraTrackSid;

  useEffect(() => {
    const element = videoRef.current;
    if (!element || !trackSid) return;
    const publication = getPublications(participant.participant).find((item) => item.trackSid === trackSid);
    if (!publication?.videoTrack) return;

    publication.videoTrack.attach(element);
    logMedia("video tile attached", {
      participant: participant.isLocal ? "local" : "remote",
      trackSid,
      element: videoElementDetails(element)
    });
    element.onloadedmetadata = () => {
      logMedia("video tile loaded metadata", {
        participant: participant.isLocal ? "local" : "remote",
        trackSid,
        element: videoElementDetails(element)
      });
    };
    element.onplaying = () => {
      logMedia("video tile playing", {
        participant: participant.isLocal ? "local" : "remote",
        trackSid,
        element: videoElementDetails(element)
      });
    };
    void element
      .play()
      .then(() => {
        logMedia("video tile play resolved", {
          participant: participant.isLocal ? "local" : "remote",
          trackSid,
          element: videoElementDetails(element)
        });
      })
      .catch((error) => {
        logMedia("video tile play failed", {
          participant: participant.isLocal ? "local" : "remote",
          trackSid,
          error: captureErrorDetails(error),
          element: videoElementDetails(element)
        });
      });

    return () => {
      element.onloadedmetadata = null;
      element.onplaying = null;
      publication.videoTrack?.detach(element);
    };
  }, [participant, trackSid]);

  useEffect(() => {
    const element = audioRef.current;
    if (!element || participant.isLocal || !playAudio) return;
    const publication = getPublications(participant.participant).find((item) =>
      participant.audioTrackSid ? item.trackSid === participant.audioTrackSid : item.kind === Track.Kind.Audio
    );
    const track = publication?.audioTrack;
    if (!track) return;

    element.muted = deafened;
    element.volume = volume / 100;
    element.autoplay = true;
    const output = element as HTMLAudioElement & { setSinkId?: (sinkId: string) => Promise<void> };
    const applySink = speakerDeviceId && output.setSinkId ? output.setSinkId(speakerDeviceId).catch(() => undefined) : Promise.resolve();
    track.attach(element);
    void applySink
      .then(() => element.play())
      .then(() => {
        logMedia("remote audio play resolved", {
          participant: participant.id,
          trackSid: publication?.trackSid,
          muted: element.muted,
          volume: element.volume,
          sink: speakerDeviceId ? "preferred" : "system-default"
        });
      })
      .catch((error) => {
        logMedia("remote audio play failed", {
          participant: participant.id,
          trackSid: publication?.trackSid,
          error: captureErrorDetails(error)
        });
      });

    return () => {
      track.detach(element);
    };
  }, [deafened, participant.audioTrackSid, participant.id, participant.isLocal, participant.participant, playAudio, speakerDeviceId, volume]);

  useEffect(() => {
    const updateSpeaker = () => setSpeakerDeviceId(preferredDevice(speakerDeviceStorageKey) ?? "");
    window.addEventListener(speakerDeviceChangeEvent, updateSpeaker);
    return () => window.removeEventListener(speakerDeviceChangeEvent, updateSpeaker);
  }, []);

  return (
    <div
      className={`${participant.isSpeaking ? "video-tile speaking" : "video-tile"} ${focus ? "video-tile-focus" : ""} ${stage ? "video-tile-stage" : ""}`}
      onDoubleClick={onFocus}
      title={onFocus ? "Double-click to focus screen share" : undefined}
    >
      {trackSid ? (
        <video ref={videoRef} autoPlay playsInline muted={participant.isLocal} className={participant.screenTrackSid ? "screen-video" : ""} />
      ) : (
        <UserAvatar user={{ username: participant.name, displayName: participant.name, avatarUrl: null, status: "online" }} size="lg" />
      )}
      {!participant.isLocal && playAudio ? <audio ref={audioRef} autoPlay /> : null}
      <span className="video-label">
        {participant.isLocal ? "You" : participant.name}
        {participant.screenTrackSid ? " · screen" : participant.cameraTrackSid ? " · camera" : ""}
      </span>
      {onFocus ? (
        <span className="focus-label">
          <Maximize2 size={11} />
        </span>
      ) : null}
      {participant.isSpeaking ? <span className="speaking-label">Speaking</span> : null}
      {!participant.isLocal && playAudio ? (
        <label className="volume-control">
          <Volume2 size={12} />
          <input type="range" min={0} max={100} value={volume} onChange={(event) => setVolume(Number(event.target.value))} />
        </label>
      ) : null}
    </div>
  );
}

function getPublications(participant: MediaParticipant["participant"]) {
  const values = participant.trackPublications.values() as unknown as Iterable<TrackPublication>;
  return Array.from(values);
}

function PartyPanel({
  users,
  party,
  onClose,
  onCreate,
  onJoin
}: {
  users: PublicUser[];
  party: PartySummary | null;
  onClose: () => void;
  onCreate: (userIds: string[]) => void;
  onJoin: () => void;
}) {
  const [selected, setSelected] = useState<string[]>([]);

  return (
    <div className="modal-backdrop">
      <section className="modal-panel">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold">Party Chat</h2>
            <p className="text-sm text-garage-300">Temporary private voice room</p>
          </div>
          <button className="icon-ghost" onClick={onClose}>
            <ChevronRight size={20} />
          </button>
        </div>
        {party ? (
          <div className="mt-5 rounded border border-signal-blue/30 bg-signal-blue/10 p-3">
            <p className="text-sm font-medium text-signal-blue">Party ready</p>
            <p className="mt-1 text-xs text-garage-200">{party.participantIds.length} joined, {party.invitedUserIds.length} invited</p>
            <button className="btn-primary mt-3" onClick={onJoin}>
              <PhoneCall size={16} />
              Join party
            </button>
          </div>
        ) : null}
        <div className="mt-5 space-y-2">
          {users.map((user) => (
            <label key={user.id} className="user-row cursor-pointer">
              <input
                type="checkbox"
                checked={selected.includes(user.id)}
                onChange={(event) =>
                  setSelected((previous) =>
                    event.target.checked ? [...previous, user.id] : previous.filter((id) => id !== user.id)
                  )
                }
              />
              <UserAvatar user={user} />
              <span className="min-w-0 flex-1 truncate text-sm">
                {user.displayName || user.username}
                <span className="ml-1 font-mono text-xs text-garage-400">#{user.friendCode}</span>
              </span>
            </label>
          ))}
        </div>
        <button className="btn-primary mt-5 w-full justify-center" disabled={selected.length === 0} onClick={() => onCreate(selected)}>
          <Plus size={16} />
          Create party
        </button>
      </section>
    </div>
  );
}

function ShareSourcePanel({
  sources,
  shareQuality,
  onShareQualityChange,
  onClose,
  onSelect
}: {
  sources: DesktopSourcePreview[];
  shareQuality: ScreenShareQuality;
  onShareQualityChange: (quality: ScreenShareQuality) => void;
  onClose: () => void;
  onSelect: (source: DesktopSourcePreview) => void;
}) {
  const [activeTab, setActiveTab] = useState<"screen" | "app">("screen");
  const displays = sources.filter((source) => source.type === "display");
  const windows = sources.filter((source) => source.type === "window");
  const activeSources = activeTab === "screen" ? displays : windows;
  const emptyMessage = activeTab === "screen" ? "No displays were found." : "No app windows were found.";

  return (
    <div className="modal-backdrop">
      <section className="share-panel">
        <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] p-5">
          <div>
            <h2 className="text-xl font-semibold">Share</h2>
          </div>
          <button className="settings-close" title="Close screen share" aria-label="Close screen share" onClick={onClose}>
            <X size={20} />
          </button>
        </div>

        <div className="max-h-[calc(100vh-10rem)] overflow-y-auto p-5">
          <div className="share-tabs" role="tablist" aria-label="Share source type">
            <button
              className={activeTab === "screen" ? "share-tab share-tab-active" : "share-tab"}
              role="tab"
              aria-selected={activeTab === "screen"}
              onClick={() => setActiveTab("screen")}
            >
              <MonitorUp size={16} />
              Screen
              <span className="share-tab-count">{displays.length}</span>
            </button>
            <button
              className={activeTab === "app" ? "share-tab share-tab-active" : "share-tab"}
              role="tab"
              aria-selected={activeTab === "app"}
              onClick={() => setActiveTab("app")}
            >
              <ScreenShare size={16} />
              App
              <span className="share-tab-count">{windows.length}</span>
            </button>
          </div>

          <div className="mt-4 flex items-center gap-1 rounded border border-white/[0.08] bg-garage-950/55 p-1" aria-label="Screen share quality">
            {(Object.keys(screenShareQualities) as ScreenShareQuality[]).map((quality) => (
              <button
                key={quality}
                className={shareQuality === quality ? "share-quality-button active" : "share-quality-button"}
                type="button"
                onClick={() => onShareQualityChange(quality)}
              >
                {screenShareQualities[quality].label}
              </button>
            ))}
          </div>

          <section className="mt-5" role="tabpanel">
            <PanelTitle icon={activeTab === "screen" ? <MonitorUp size={16} /> : <ScreenShare size={16} />} label={activeTab === "screen" ? "Displays" : "Running apps"} />
            {activeSources.length > 0 ? (
              <div className="share-source-grid">
                {activeSources.map((source) => (
                  <ShareSourceButton key={source.id} source={source} onSelect={onSelect} />
                ))}
              </div>
            ) : (
              <p className="mt-3 rounded border border-white/[0.08] bg-garage-850 p-4 text-sm text-garage-300">{emptyMessage}</p>
            )}
          </section>
        </div>
      </section>
    </div>
  );
}

function ScreenPermissionPanel({ onClose, onOpenSettings }: { onClose: () => void; onOpenSettings: () => void }) {
  return (
    <div className="modal-backdrop">
      <section className="share-panel">
        <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] p-5">
          <div>
            <h2 className="text-xl font-semibold">Screen Recording</h2>
            <p className="mt-1 text-sm text-garage-300">Camp needs macOS Screen Recording permission before sharing your display.</p>
          </div>
          <button className="settings-close" title="Close permission help" aria-label="Close permission help" onClick={onClose}>
            <X size={20} />
          </button>
        </div>

        <div className="space-y-4 p-5">
          <p className="rounded border border-white/[0.08] bg-garage-850 p-4 text-sm text-garage-200">
            If Camp is not listed, open the packaged Camp app once, click Share again, then return here after enabling it.
          </p>
          <div className="flex justify-end gap-2">
            <button className="btn-muted" onClick={onClose}>
              Close
            </button>
            <button className="btn-primary" onClick={onOpenSettings}>
              <Settings size={16} />
              Open Settings
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

function ShareSourceButton({ source, onSelect }: { source: DesktopSourcePreview; onSelect: (source: DesktopSourcePreview) => void }) {
  return (
    <button className="share-source-button" onClick={() => onSelect(source)}>
      <img src={source.thumbnail} alt="" />
      <span className="truncate px-3 py-2 text-left text-sm font-medium text-garage-100">{source.name}</span>
    </button>
  );
}

function SettingsPanel({
  apiUrl,
  wsUrl,
  liveKitUrl,
  socketState,
  token,
  currentUser,
  liveKitStatus,
  onClose,
  onLogout,
  onUserUpdated
}: {
  apiUrl: string;
  wsUrl: string;
  liveKitUrl: string | null;
  socketState: string;
  token: string;
  currentUser: PublicUser;
  liveKitStatus: string;
  onClose: () => void;
  onLogout: () => void;
  onUserUpdated: (result: AuthResponse) => void;
}) {
  const [activeTab, setActiveTab] = useState<PermissionTab>("devices");
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [permissionStatuses, setPermissionStatuses] = useState<MediaPermissionStatuses | null>(null);
  const [permissionBusy, setPermissionBusy] = useState<PermissionKind | "refresh" | null>(null);
  const [permissionError, setPermissionError] = useState<string | null>(null);
  const [selectedMicId, setSelectedMicId] = useState(() => localStorage.getItem(micDeviceStorageKey) ?? "");
  const [selectedCameraId, setSelectedCameraId] = useState(() => localStorage.getItem(cameraDeviceStorageKey) ?? "");
  const [selectedSpeakerId, setSelectedSpeakerId] = useState(() => localStorage.getItem(speakerDeviceStorageKey) ?? "");
  const [previewEnabled, setPreviewEnabled] = useState(false);
  const [cameraPreviewActive, setCameraPreviewActive] = useState(false);
  const [deviceError, setDeviceError] = useState<string | null>(null);
  const [micLevel, setMicLevel] = useState(0);
  const [accountName, setAccountName] = useState(currentUser.username);
  const [displayName, setDisplayName] = useState(currentUser.displayName ?? currentUser.username);
  const [avatarUrl, setAvatarUrl] = useState(currentUser.avatarUrl ?? "");
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileMessage, setProfileMessage] = useState<string | null>(null);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordMessage, setPasswordMessage] = useState<string | null>(null);
  const [showAccountPasswords, setShowAccountPasswords] = useState(false);
  const [appInfo, setAppInfo] = useState<CampAppInfo | null>(null);
  const [apiStatus, setApiStatus] = useState<"checking" | "online" | "offline">("checking");
  const [serverVersion, setServerVersion] = useState<string | null>(null);
  const [diagnosticsMessage, setDiagnosticsMessage] = useState<string | null>(null);
  const [diagnosticsError, setDiagnosticsError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const microphones = useMemo(() => devices.filter((device) => device.kind === "audioinput"), [devices]);
  const cameras = useMemo(() => devices.filter((device) => device.kind === "videoinput"), [devices]);
  const speakers = useMemo(() => devices.filter((device) => device.kind === "audiooutput"), [devices]);

  const loadDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) {
      setDeviceError("This runtime does not expose media device controls.");
      return;
    }

    try {
      const nextDevices = await navigator.mediaDevices.enumerateDevices();
      setDevices(nextDevices);
      setDeviceError(null);
    } catch (error) {
      setDeviceError(error instanceof Error ? error.message : "Unable to read media devices.");
    }
  }, []);

  const loadPermissionStatuses = useCallback(async () => {
    if (!window.garageNetDesktop?.getMediaPermissionStatuses) {
      setPermissionStatuses({ camera: "unknown", microphone: "unknown", screen: "unknown" });
      return;
    }

    try {
      const statuses = await window.garageNetDesktop.getMediaPermissionStatuses();
      setPermissionStatuses(statuses);
      setPermissionError(null);
    } catch (error) {
      setPermissionError(error instanceof Error ? error.message : "Unable to read permissions.");
    }
  }, []);

  const loadConnectionDiagnostics = useCallback(async () => {
    setApiStatus("checking");
    setDiagnosticsError(null);
    try {
      const [serverInfo, nextAppInfo] = await Promise.all([
        apiRequest<{ service: string; version: string }>("/version", { token }),
        window.garageNetDesktop?.getAppInfo?.() ??
          Promise.resolve({
            version: "dev",
            platform: navigator.platform,
            arch: "browser",
            packaged: false
          })
      ]);
      setApiStatus("online");
      setServerVersion(serverInfo.version);
      setAppInfo(nextAppInfo);
    } catch (error) {
      setApiStatus("offline");
      setDiagnosticsError(error instanceof Error ? error.message : "Unable to reach Camp server");
      setAppInfo({
        version: "dev",
        platform: navigator.platform,
        arch: "browser",
        packaged: false
      });
    }
  }, [token]);

  useEffect(() => {
    void loadDevices();
    navigator.mediaDevices?.addEventListener?.("devicechange", loadDevices);
    return () => navigator.mediaDevices?.removeEventListener?.("devicechange", loadDevices);
  }, [loadDevices]);

  useEffect(() => {
    void loadPermissionStatuses();
    const interval = window.setInterval(() => {
      void loadPermissionStatuses();
    }, 5000);
    return () => window.clearInterval(interval);
  }, [loadPermissionStatuses]);

  useEffect(() => {
    void loadConnectionDiagnostics();
  }, [loadConnectionDiagnostics]);

  useEffect(() => {
    localStorage.setItem(micDeviceStorageKey, selectedMicId);
  }, [selectedMicId]);

  useEffect(() => {
    localStorage.setItem(cameraDeviceStorageKey, selectedCameraId);
  }, [selectedCameraId]);

  useEffect(() => {
    localStorage.setItem(speakerDeviceStorageKey, selectedSpeakerId);
    window.dispatchEvent(new CustomEvent(speakerDeviceChangeEvent, { detail: selectedSpeakerId }));
  }, [selectedSpeakerId]);

  useEffect(() => {
    setAccountName(currentUser.username);
    setDisplayName(currentUser.displayName ?? currentUser.username);
    setAvatarUrl(currentUser.avatarUrl ?? "");
  }, [currentUser.avatarUrl, currentUser.displayName, currentUser.username]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (!previewEnabled) {
      if (videoRef.current) videoRef.current.srcObject = null;
      setCameraPreviewActive(false);
      setMicLevel(0);
      return;
    }

    let stopped = false;
    let animationFrame = 0;
    let audioContext: AudioContext | null = null;
    let previewStream: MediaStream | null = null;

    async function startPreview() {
      try {
        const stream = new MediaStream();
        let cameraError: unknown = null;
        let micError: unknown = null;

        logMedia("settings preview requested", {
          cameraDeviceId: selectedCameraId ? "preferred" : "system-default",
          micDeviceId: selectedMicId ? "preferred" : "system-default",
          statuses: await window.garageNetDesktop?.getMediaPermissionStatuses()
        });
        const cameraAccessGranted = await requestNativeMediaAccess("camera");
        const microphoneAccessGranted = await requestNativeMediaAccess("microphone");

        try {
          if (!cameraAccessGranted) {
            throw new Error("Camera permission was denied.");
          }
          const cameraStream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: selectedCameraId ? { deviceId: { exact: selectedCameraId } } : true
          });
          cameraStream.getVideoTracks().forEach((track) => stream.addTrack(track));
        } catch (error) {
          cameraError = error;
        }

        try {
          if (!microphoneAccessGranted) {
            throw new Error("Microphone permission was denied.");
          }
          const micStream = await navigator.mediaDevices.getUserMedia({
            audio: selectedMicId ? { deviceId: { exact: selectedMicId } } : true,
            video: false
          });
          micStream.getAudioTracks().forEach((track) => stream.addTrack(track));
        } catch (error) {
          micError = error;
        }

        if (stream.getTracks().length === 0) {
          throw new Error(
            `Camera: ${captureErrorDetails(cameraError).message}; microphone: ${captureErrorDetails(micError).message}`
          );
        }

        if (stopped) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }

        previewStream = stream;
        setDeviceError(null);
        setCameraPreviewActive(stream.getVideoTracks().some((track) => track.readyState === "live"));
        logMedia("settings preview stream started", {
          audioTracks: stream.getAudioTracks().map((track) => ({ label: track.label, enabled: track.enabled, readyState: track.readyState })),
          videoTracks: stream.getVideoTracks().map((track) => ({ label: track.label, enabled: track.enabled, readyState: track.readyState })),
          cameraError: cameraError ? captureErrorDetails(cameraError) : null,
          micError: micError ? captureErrorDetails(micError) : null
        });
        setDeviceError(
          cameraError
            ? `Camera unavailable: ${captureErrorDetails(cameraError).message}`
            : micError
              ? `Microphone unavailable: ${captureErrorDetails(micError).message}`
              : null
        );

        if (videoRef.current) {
          const element = videoRef.current;
          element.srcObject = stream;
          element.onloadedmetadata = () => {
            logMedia("settings preview loaded metadata", { element: videoElementDetails(element) });
          };
          element.onplaying = () => {
            logMedia("settings preview playing", { element: videoElementDetails(element) });
          };
          logMedia("settings preview video element assigned", { element: videoElementDetails(element) });
          await element
            .play()
            .then(() => {
              logMedia("settings preview play resolved", { element: videoElementDetails(element) });
            })
            .catch((error) => {
              logMedia("settings preview play failed", {
                error: captureErrorDetails(error),
                element: videoElementDetails(element)
              });
            });
          window.setTimeout(() => {
            logMedia("settings preview video element settled", { element: videoElementDetails(element) });
          }, 750);
        }

        await loadDevices();

        const audioTracks = stream.getAudioTracks();
        if (audioTracks.length > 0) {
          audioContext = new AudioContext();
          const source = audioContext.createMediaStreamSource(new MediaStream(audioTracks));
          const analyser = audioContext.createAnalyser();
          const data = new Uint8Array(analyser.fftSize);
          source.connect(analyser);

          const updateLevel = () => {
            analyser.getByteTimeDomainData(data);
            let sum = 0;
            for (const value of data) {
              const centered = value - 128;
              sum += centered * centered;
            }
            const rms = Math.sqrt(sum / data.length);
            setMicLevel(Math.min(100, Math.round((rms / 42) * 100)));
            animationFrame = window.requestAnimationFrame(updateLevel);
          };

          updateLevel();
        }
      } catch (error) {
        setPreviewEnabled(false);
        setCameraPreviewActive(false);
        logMedia("settings preview failed", {
          error: captureErrorDetails(error),
          statuses: await window.garageNetDesktop?.getMediaPermissionStatuses()
        });
        setDeviceError(error instanceof Error ? error.message : "Unable to start camera or microphone preview.");
      }
    }

    void startPreview();

    return () => {
      stopped = true;
      window.cancelAnimationFrame(animationFrame);
      previewStream?.getTracks().forEach((track) => track.stop());
      void audioContext?.close();
      if (videoRef.current) {
        videoRef.current.onloadedmetadata = null;
        videoRef.current.onplaying = null;
        videoRef.current.srcObject = null;
      }
      setCameraPreviewActive(false);
      setMicLevel(0);
    };
  }, [loadDevices, previewEnabled, selectedCameraId, selectedMicId]);

  const socketTone = socketState === "online" ? "text-signal-green" : socketState === "connecting" ? "text-amber-300" : "text-signal-red";
  const diagnosticEndpointIndex = getActiveEndpointIndex();
  const diagnosticEndpointLabel = getActiveEndpointLabel();
  const diagnosticApiUrl = API_URLS[diagnosticEndpointIndex] ?? apiUrl;
  const diagnosticWsUrl = WS_URLS[diagnosticEndpointIndex] ?? wsUrl;
  const diagnosticLiveKitUrl = LIVEKIT_URLS[diagnosticEndpointIndex] ?? liveKitUrl;

  async function saveProfile(event: React.FormEvent) {
    event.preventDefault();
    setProfileBusy(true);
    setProfileError(null);
    setProfileMessage(null);

    try {
      const result = await apiRequest<AuthResponse>("/me/profile", {
        method: "PATCH",
        token,
        body: jsonBody({ username: accountName, displayName, avatarUrl })
      });
      onUserUpdated(result);
      setProfileMessage("Account updated");
    } catch (error) {
      setProfileError(error instanceof Error ? error.message : "Unable to update account");
    } finally {
      setProfileBusy(false);
    }
  }

  async function handleAvatarFile(file: File | null) {
    setProfileError(null);
    setProfileMessage(null);

    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setProfileError("Profile picture must be an image");
      return;
    }

    try {
      const dataUrl = await fileToAvatarDataUrl(file);
      setAvatarUrl(dataUrl);
    } catch (error) {
      setProfileError(error instanceof Error ? error.message : "Unable to read profile picture");
    }
  }

  async function changePassword(event: React.FormEvent) {
    event.preventDefault();
    setPasswordBusy(true);
    setPasswordError(null);
    setPasswordMessage(null);

    if (newPassword !== confirmNewPassword) {
      setPasswordError("Passwords do not match");
      setPasswordBusy(false);
      return;
    }

    try {
      await apiRequest<{ ok: boolean }>("/me/password", {
        method: "POST",
        token,
        body: jsonBody({ currentPassword, newPassword })
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmNewPassword("");
      setPasswordMessage("Password updated");
    } catch (error) {
      setPasswordError(error instanceof Error ? error.message : "Unable to update password");
    } finally {
      setPasswordBusy(false);
    }
  }

  async function refreshPermissions() {
    setPermissionBusy("refresh");
    await loadPermissionStatuses();
    await loadConnectionDiagnostics();
    setPermissionBusy(null);
  }

  async function copyDiagnostics() {
    setDiagnosticsMessage(null);
    setDiagnosticsError(null);
    const lines = [
      "Camp diagnostics",
      `App version: ${appInfo?.version ?? "unknown"}`,
      `Server version: ${serverVersion ?? "unknown"}`,
      `Platform: ${appInfo ? `${appInfo.platform}/${appInfo.arch}` : navigator.platform}`,
      `Packaged: ${appInfo?.packaged ?? false}`,
      `Endpoint: ${diagnosticEndpointLabel}`,
      `API URL: ${diagnosticApiUrl}`,
      `Socket.IO URL: ${diagnosticWsUrl}`,
      `LiveKit URL: ${diagnosticLiveKitUrl ?? "server-provided"}`,
      `API status: ${apiStatus}`,
      `Socket.IO status: ${socketState}`,
      `LiveKit status: ${liveKitStatus}`,
      `Camera permission: ${permissionStatuses?.camera ?? "unknown"}`,
      `Microphone permission: ${permissionStatuses?.microphone ?? "unknown"}`,
      `Screen recording permission: ${permissionStatuses?.screen ?? "unknown"}`
    ];

    try {
      const text = lines.join("\n");
      if (window.garageNetDesktop?.copyText) {
        await window.garageNetDesktop.copyText(text);
      } else {
        await navigator.clipboard.writeText(text);
      }
      setDiagnosticsMessage("Diagnostics copied");
    } catch (error) {
      setDiagnosticsError(error instanceof Error ? error.message : "Unable to copy diagnostics");
    }
  }

  async function openPermission(kind: PermissionKind) {
    setPermissionBusy(kind);
    setPermissionError(null);

    try {
      if (kind === "camera" || kind === "microphone") {
        await window.garageNetDesktop?.requestMediaAccess(kind);
        await primeMediaPermission(kind);
      }
      if (kind === "screen") {
        await window.garageNetDesktop?.getDesktopSources().catch(() => []);
      }

      await window.garageNetDesktop?.openMediaPermissionSettings(kind);
      await loadPermissionStatuses();
    } catch (error) {
      setPermissionError(error instanceof Error ? error.message : "Unable to open macOS permissions.");
    } finally {
      setPermissionBusy(null);
    }
  }

  return (
    <div className="modal-backdrop">
      <section className="settings-shell">
        <div className="flex items-start justify-between border-b border-white/[0.08] p-5">
          <div>
            <h2 className="text-xl font-semibold">Settings</h2>
            <p className="mt-1 text-sm text-garage-300">Tune Camp for this computer.</p>
          </div>
          <button className="settings-close" title="Close settings" aria-label="Close settings" onClick={onClose}>
            <X size={20} />
          </button>
        </div>
        <div className="grid min-h-[560px] grid-cols-1 md:grid-cols-[220px_1fr]">
          <nav className="settings-sidebar" aria-label="Settings sections">
            <button className={activeTab === "devices" ? "settings-tab settings-tab-active" : "settings-tab"} onClick={() => setActiveTab("devices")}>
              <Mic size={17} />
              Devices
            </button>
            <button className={activeTab === "permissions" ? "settings-tab settings-tab-active" : "settings-tab"} onClick={() => setActiveTab("permissions")}>
              <ShieldCheck size={17} />
              Permissions
            </button>
            <button className={activeTab === "connection" ? "settings-tab settings-tab-active" : "settings-tab"} onClick={() => setActiveTab("connection")}>
              <Radio size={17} />
              Connection
            </button>
            <button className={activeTab === "account" ? "settings-tab settings-tab-active" : "settings-tab"} onClick={() => setActiveTab("account")}>
              <Settings size={17} />
              Account
            </button>
            {currentUser.admin ? (
              <button className={activeTab === "admin" ? "settings-tab settings-tab-active" : "settings-tab"} onClick={() => setActiveTab("admin")}>
                <Users size={17} />
                Admin
              </button>
            ) : null}
          </nav>

          <div className="settings-content">
            {activeTab === "devices" ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-semibold">Voice and video</h3>
                    <p className="text-sm text-garage-300">Choose the devices Camp should prefer on this machine.</p>
                  </div>
                  <button className={previewEnabled ? "btn-secondary" : "btn-primary"} onClick={() => setPreviewEnabled((value) => !value)}>
                    {previewEnabled ? <MicOff size={16} /> : <Camera size={16} />}
                    {previewEnabled ? "Stop preview" : "Start preview"}
                  </button>
                </div>

                {deviceError ? <div className="rounded border border-signal-red/25 bg-signal-red/10 p-3 text-sm text-signal-red">{deviceError}</div> : null}

                <div className="grid gap-4 lg:grid-cols-[1fr_260px]">
                  <div className="space-y-4">
                    <section className="settings-card">
                      <div className="flex items-center gap-2 text-sm font-semibold text-garage-100">
                        <Mic size={16} />
                        Microphone
                      </div>
                      <select className="field-input" value={selectedMicId} onChange={(event) => setSelectedMicId(event.target.value)}>
                        <option value="">System default</option>
                        {microphones.map((device, index) => (
                          <option key={device.deviceId || index} value={device.deviceId}>
                            {device.label || `Microphone ${index + 1}`}
                          </option>
                        ))}
                      </select>
                      <div className="mt-4">
                        <div className="mb-2 flex items-center justify-between text-xs text-garage-300">
                          <span>Input level</span>
                          <span>{previewEnabled ? `${micLevel}%` : "Preview off"}</span>
                        </div>
                        <div className="level-meter" aria-label="Microphone input level">
                          <span className="level-meter-fill" style={{ width: `${micLevel}%` }} />
                        </div>
                      </div>
                    </section>

                    <section className="settings-card">
                      <div className="flex items-center gap-2 text-sm font-semibold text-garage-100">
                        <Volume2 size={16} />
                        Speaker
                      </div>
                      <select className="field-input" value={selectedSpeakerId} onChange={(event) => setSelectedSpeakerId(event.target.value)}>
                        <option value="">System default</option>
                        {speakers.map((device, index) => (
                          <option key={device.deviceId || index} value={device.deviceId}>
                            {device.label || `Speaker ${index + 1}`}
                          </option>
                        ))}
                      </select>
                      <p className="mt-2 text-xs text-garage-400">Output selection is saved for call audio where the runtime supports it.</p>
                    </section>
                  </div>

                  <section className="settings-card">
                    <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-garage-100">
                      <Camera size={16} />
                      Camera
                    </div>
                    <div className="camera-preview">
                      <video ref={videoRef} autoPlay muted playsInline />
                      {!previewEnabled ? <span>Preview off</span> : null}
                      {previewEnabled && !cameraPreviewActive ? <span>Starting camera</span> : null}
                    </div>
                    <select className="field-input" value={selectedCameraId} onChange={(event) => setSelectedCameraId(event.target.value)}>
                      <option value="">System default</option>
                      {cameras.map((device, index) => (
                        <option key={device.deviceId || index} value={device.deviceId}>
                          {device.label || `Camera ${index + 1}`}
                        </option>
                      ))}
                    </select>
                  </section>
                </div>
              </div>
            ) : null}

            {activeTab === "permissions" ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-semibold">Permissions</h3>
                    <p className="text-sm text-garage-300">Current macOS access for media features.</p>
                  </div>
                  <button className="btn-secondary" disabled={permissionBusy === "refresh"} onClick={() => void refreshPermissions()}>
                    <RefreshCw size={16} />
                    Refresh
                  </button>
                </div>

                {permissionError ? <div className="rounded border border-signal-red/25 bg-signal-red/10 p-3 text-sm text-signal-red">{permissionError}</div> : null}

                <div className="grid gap-3">
                  <PermissionRow
                    busy={permissionBusy === "camera"}
                    icon={<Camera size={17} />}
                    label="Camera"
                    status={permissionStatuses?.camera ?? "unknown"}
                    onOpen={() => void openPermission("camera")}
                  />
                  <PermissionRow
                    busy={permissionBusy === "microphone"}
                    icon={<Mic size={17} />}
                    label="Microphone"
                    status={permissionStatuses?.microphone ?? "unknown"}
                    onOpen={() => void openPermission("microphone")}
                  />
                  <PermissionRow
                    busy={permissionBusy === "screen"}
                    icon={<ScreenShare size={17} />}
                    label="Screen Recording"
                    status={permissionStatuses?.screen ?? "unknown"}
                    onOpen={() => void openPermission("screen")}
                  />
                </div>
                <p className="text-xs text-garage-400">
                  macOS may list this permission under Camp or a Camp Helper entry. Toggle the matching entry on, then return here and refresh.
                </p>
              </div>
            ) : null}

            {activeTab === "connection" ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-semibold">Diagnostics</h3>
                    <p className="text-sm text-garage-300">Connection, endpoint, version, and permission status.</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button className="btn-secondary" onClick={() => void loadConnectionDiagnostics()}>
                      <RefreshCw size={16} />
                      Refresh
                    </button>
                    <button className="btn-primary" onClick={() => void copyDiagnostics()}>
                      Copy diagnostics
                    </button>
                  </div>
                </div>

                {diagnosticsError ? <p className="rounded bg-signal-red/10 px-3 py-2 text-sm text-signal-red">{diagnosticsError}</p> : null}
                {diagnosticsMessage ? <p className="rounded bg-signal-green/10 px-3 py-2 text-sm text-signal-green">{diagnosticsMessage}</p> : null}

                <dl className="grid gap-3 text-sm md:grid-cols-3">
                  <div className="settings-card">
                    <dt className="text-garage-400">API</dt>
                    <dd className={`mt-1 font-medium capitalize ${apiStatus === "online" ? "text-signal-green" : apiStatus === "checking" ? "text-amber-300" : "text-signal-red"}`}>
                      {apiStatus}
                    </dd>
                  </div>
                  <div className="settings-card">
                    <dt className="text-garage-400">Socket.IO</dt>
                    <dd className={`mt-1 font-medium capitalize ${socketTone}`}>{socketState}</dd>
                  </div>
                  <div className="settings-card">
                    <dt className="text-garage-400">LiveKit</dt>
                    <dd className="mt-1 font-medium capitalize text-garage-100">{liveKitStatus}</dd>
                  </div>
                </dl>

                <dl className="grid gap-3 text-sm">
                  <div className="settings-card">
                    <dt className="text-garage-400">Active endpoint</dt>
                    <dd className="mt-1 font-medium capitalize text-garage-100">{diagnosticEndpointLabel.replace("-", " ")}</dd>
                  </div>
                  <div className="settings-card">
                    <dt className="text-garage-400">API</dt>
                    <dd className="mt-1 break-all text-garage-100">{diagnosticApiUrl}</dd>
                  </div>
                  <div className="settings-card">
                    <dt className="text-garage-400">WebSocket</dt>
                    <dd className="mt-1 break-all text-garage-100">{diagnosticWsUrl}</dd>
                  </div>
                  <div className="settings-card">
                    <dt className="text-garage-400">LiveKit</dt>
                    <dd className="mt-1 break-all text-garage-100">{diagnosticLiveKitUrl ?? "Server-provided"}</dd>
                  </div>
                </dl>

                <dl className="grid gap-3 text-sm md:grid-cols-2">
                  <div className="settings-card">
                    <dt className="text-garage-400">App version</dt>
                    <dd className="mt-1 text-garage-100">{appInfo?.version ?? "unknown"}</dd>
                    <dd className="mt-1 text-xs text-garage-400">
                      {appInfo ? `${appInfo.platform}/${appInfo.arch}${appInfo.packaged ? " packaged" : " dev"}` : navigator.platform}
                    </dd>
                  </div>
                  <div className="settings-card">
                    <dt className="text-garage-400">Server version</dt>
                    <dd className="mt-1 text-garage-100">{serverVersion ?? "unknown"}</dd>
                  </div>
                </dl>

                <dl className="grid gap-3 text-sm md:grid-cols-3">
                  <div className="settings-card">
                    <dt className="text-garage-400">Microphone</dt>
                    <dd className="mt-1 capitalize text-garage-100">{permissionStatuses?.microphone ?? "unknown"}</dd>
                  </div>
                  <div className="settings-card">
                    <dt className="text-garage-400">Camera</dt>
                    <dd className="mt-1 capitalize text-garage-100">{permissionStatuses?.camera ?? "unknown"}</dd>
                  </div>
                  <div className="settings-card">
                    <dt className="text-garage-400">Screen recording</dt>
                    <dd className="mt-1 capitalize text-garage-100">{permissionStatuses?.screen ?? "unknown"}</dd>
                  </div>
                </dl>
              </div>
            ) : null}

            {activeTab === "account" ? (
              <div className="space-y-4">
                <div>
                  <h3 className="text-lg font-semibold">Account</h3>
                  <p className="text-sm text-garage-300">Manage your Camp identity on this server.</p>
                </div>

                <section className="settings-card">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-garage-100">Friend code</p>
                      <p className="text-xs text-garage-400">Permanent account identifier</p>
                    </div>
                    <div className="rounded border border-signal-blue/25 bg-signal-blue/10 px-4 py-2 font-mono text-lg font-semibold text-signal-blue">
                      #{currentUser.friendCode}
                    </div>
                  </div>
                </section>

                <form className="settings-card" onSubmit={saveProfile}>
                  <div className="mb-4 flex items-center gap-2 text-sm font-semibold text-garage-100">
                    <UserPlus size={16} />
                    Profile
                  </div>
                  <div className="mb-5 flex flex-wrap items-center gap-4">
                    <UserAvatar
                      user={{
                        username: accountName,
                        displayName,
                        avatarUrl: avatarUrl || null,
                        status: currentUser.status
                      }}
                      size="lg"
                    />
                    <div className="flex flex-wrap gap-2">
                      <label className="btn-secondary cursor-pointer">
                        Choose picture
                        <input
                          className="hidden"
                          type="file"
                          accept="image/*"
                          onChange={(event) => void handleAvatarFile(event.target.files?.[0] ?? null)}
                        />
                      </label>
                      {avatarUrl ? (
                        <button className="btn-secondary" type="button" onClick={() => setAvatarUrl("")}>
                          Remove
                        </button>
                      ) : null}
                    </div>
                  </div>
                  <label className="field-label">
                    Account name
                    <input className="field-input" value={accountName} onChange={(event) => setAccountName(event.target.value)} />
                  </label>
                  <label className="field-label">
                    Display name
                    <input className="field-input" value={displayName} onChange={(event) => setDisplayName(event.target.value)} />
                  </label>
                  {profileError ? <p className="mb-3 rounded bg-signal-red/10 px-3 py-2 text-sm text-signal-red">{profileError}</p> : null}
                  {profileMessage ? <p className="mb-3 rounded bg-signal-green/10 px-3 py-2 text-sm text-signal-green">{profileMessage}</p> : null}
                  <button className="btn-primary" disabled={profileBusy}>
                    {profileBusy ? "Saving..." : "Save profile"}
                  </button>
                </form>

                <form className="settings-card" onSubmit={changePassword}>
                  <div className="mb-4 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-sm font-semibold text-garage-100">
                      <Settings size={16} />
                      Password
                    </div>
                    <button
                      aria-label={showAccountPasswords ? "Hide passwords" : "Show passwords"}
                      className="icon-ghost"
                      type="button"
                      onClick={() => setShowAccountPasswords((value) => !value)}
                    >
                      {showAccountPasswords ? <EyeOff size={17} /> : <Eye size={17} />}
                    </button>
                  </div>
                  <label className="field-label">
                    Current password
                    <input
                      className="field-input"
                      type={showAccountPasswords ? "text" : "password"}
                      value={currentPassword}
                      onChange={(event) => setCurrentPassword(event.target.value)}
                    />
                  </label>
                  <label className="field-label">
                    New password
                    <input
                      className="field-input"
                      type={showAccountPasswords ? "text" : "password"}
                      value={newPassword}
                      onChange={(event) => setNewPassword(event.target.value)}
                    />
                  </label>
                  <label className="field-label">
                    Confirm new password
                    <input
                      className="field-input"
                      type={showAccountPasswords ? "text" : "password"}
                      value={confirmNewPassword}
                      onChange={(event) => setConfirmNewPassword(event.target.value)}
                    />
                  </label>
                  {passwordError ? <p className="mb-3 rounded bg-signal-red/10 px-3 py-2 text-sm text-signal-red">{passwordError}</p> : null}
                  {passwordMessage ? <p className="mb-3 rounded bg-signal-green/10 px-3 py-2 text-sm text-signal-green">{passwordMessage}</p> : null}
                  <button className="btn-primary" disabled={passwordBusy}>
                    {passwordBusy ? "Updating..." : "Update password"}
                  </button>
                </form>

                <section className="settings-card">
                  <p className="text-sm text-garage-200">Sign out of Camp on this computer.</p>
                  <button className="btn-secondary mt-4" onClick={onLogout}>
                    <LogOut size={16} />
                    Logout
                  </button>
                </section>
              </div>
            ) : null}

            {activeTab === "admin" && currentUser.admin ? <AdminSettingsPanel token={token} currentUserId={currentUser.id} /> : null}
          </div>
        </div>
      </section>
    </div>
  );
}

function AdminSettingsPanel({ token, currentUserId }: { token: string; currentUserId: string }) {
  const [users, setUsers] = useState<AdminUserSummary[]>([]);
  const [inviteCodes, setInviteCodes] = useState<InviteCodeSummary[]>([]);
  const [busy, setBusy] = useState<string | null>("load");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [temporaryPassword, setTemporaryPassword] = useState<string | null>(null);
  const [inviteCode, setInviteCode] = useState("");
  const [inviteMaxUses, setInviteMaxUses] = useState("1");
  const [inviteExpiresAt, setInviteExpiresAt] = useState("");

  const loadAdminData = useCallback(async () => {
    setBusy("load");
    setError(null);
    try {
      const [userResponse, inviteResponse] = await Promise.all([
        apiRequest<{ users: AdminUserSummary[] }>("/admin/users", { token }),
        apiRequest<{ inviteCodes: InviteCodeSummary[] }>("/admin/invite-codes", { token })
      ]);
      setUsers(userResponse.users);
      setInviteCodes(inviteResponse.inviteCodes);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load admin data");
    } finally {
      setBusy(null);
    }
  }, [token]);

  useEffect(() => {
    void loadAdminData();
  }, [loadAdminData]);

  function replaceUser(user: AdminUserSummary) {
    setUsers((previous) => previous.map((item) => (item.id === user.id ? user : item)));
  }

  function replaceInvite(inviteCodeSummary: InviteCodeSummary) {
    setInviteCodes((previous) => previous.map((item) => (item.id === inviteCodeSummary.id ? inviteCodeSummary : item)));
  }

  async function runUserAction(userId: string, action: "disable" | "enable" | "reset-password") {
    setBusy(`${action}:${userId}`);
    setError(null);
    setMessage(null);
    setTemporaryPassword(null);
    try {
      const response = await apiRequest<{ user: AdminUserSummary; temporaryPassword?: string }>(`/admin/users/${userId}/${action}`, {
        method: "POST",
        token
      });
      replaceUser(response.user);
      if (response.temporaryPassword) {
        setTemporaryPassword(response.temporaryPassword);
        setMessage("Temporary password generated");
      } else {
        setMessage(action === "disable" ? "User disabled" : "User enabled");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Admin action failed");
    } finally {
      setBusy(null);
    }
  }

  async function createInvite(event: React.FormEvent) {
    event.preventDefault();
    setBusy("create-invite");
    setError(null);
    setMessage(null);
    try {
      const response = await apiRequest<{ inviteCode: InviteCodeSummary }>("/admin/invite-codes", {
        method: "POST",
        token,
        body: jsonBody({
          code: inviteCode || undefined,
          maxUses: Number(inviteMaxUses) || 1,
          expiresAt: inviteExpiresAt ? new Date(inviteExpiresAt).toISOString() : null
        })
      });
      setInviteCodes((previous) => [response.inviteCode, ...previous]);
      setInviteCode("");
      setInviteMaxUses("1");
      setInviteExpiresAt("");
      setMessage(`Invite ${response.inviteCode.code} created`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to create invite code");
    } finally {
      setBusy(null);
    }
  }

  async function revokeInvite(inviteId: string) {
    setBusy(`revoke:${inviteId}`);
    setError(null);
    setMessage(null);
    try {
      const response = await apiRequest<{ inviteCode: InviteCodeSummary }>(`/admin/invite-codes/${inviteId}/revoke`, {
        method: "POST",
        token
      });
      replaceInvite(response.inviteCode);
      setMessage("Invite revoked");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to revoke invite code");
    } finally {
      setBusy(null);
    }
  }

  async function copyTemporaryPassword() {
    if (!temporaryPassword) return;
    await navigator.clipboard?.writeText(temporaryPassword).catch(() => undefined);
    setMessage("Temporary password copied");
  }

  const activeInvites = inviteCodes.filter((invite) => !invite.revokedAt && (!invite.expiresAt || new Date(invite.expiresAt) > new Date()) && invite.uses < invite.maxUses);
  const onlineCount = users.filter((user) => user.status === "online").length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold">Admin</h3>
          <p className="text-sm text-garage-300">
            {users.length} users, {onlineCount} online, {activeInvites.length} active invites
          </p>
        </div>
        <button className="btn-secondary" disabled={busy === "load"} onClick={() => void loadAdminData()}>
          <RefreshCw size={16} />
          Refresh
        </button>
      </div>

      {error ? <p className="rounded bg-signal-red/10 px-3 py-2 text-sm text-signal-red">{error}</p> : null}
      {message ? <p className="rounded bg-signal-green/10 px-3 py-2 text-sm text-signal-green">{message}</p> : null}

      {temporaryPassword ? (
        <section className="settings-card">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-garage-100">Temporary password</p>
              <p className="mt-1 break-all font-mono text-sm text-signal-blue">{temporaryPassword}</p>
            </div>
            <button className="btn-secondary" onClick={() => void copyTemporaryPassword()}>
              Copy
            </button>
          </div>
        </section>
      ) : null}

      <form className="settings-card" onSubmit={createInvite}>
        <div className="mb-4 flex items-center gap-2 text-sm font-semibold text-garage-100">
          <UserPlus size={16} />
          Create invite
        </div>
        <div className="grid gap-3 lg:grid-cols-[1fr_110px_190px_auto]">
          <label className="field-label mb-0">
            Code
            <input className="field-input font-mono uppercase" value={inviteCode} onChange={(event) => setInviteCode(event.target.value.toUpperCase())} />
          </label>
          <label className="field-label mb-0">
            Uses
            <input className="field-input" min={1} max={100} type="number" value={inviteMaxUses} onChange={(event) => setInviteMaxUses(event.target.value)} />
          </label>
          <label className="field-label mb-0">
            Expires
            <input className="field-input" type="datetime-local" value={inviteExpiresAt} onChange={(event) => setInviteExpiresAt(event.target.value)} />
          </label>
          <button className="btn-primary self-end" disabled={busy === "create-invite"}>
            Create
          </button>
        </div>
      </form>

      <section className="settings-card">
        <div className="mb-4 flex items-center gap-2 text-sm font-semibold text-garage-100">
          <Users size={16} />
          Users
        </div>
        <div className="space-y-2">
          {users.map((user) => (
            <div key={user.id} className="rounded border border-white/[0.06] bg-garage-900/70 p-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-garage-100">
                    {user.displayName || user.username} <span className="font-mono text-xs text-garage-400">#{user.friendCode}</span>
                  </p>
                  <p className="mt-1 text-xs text-garage-400">
                    @{user.username} · {user.admin ? "admin" : "member"} · {user.status}
                  </p>
                  <p className="mt-1 text-xs text-garage-500">
                    Joined {formatDateTime(user.createdAt)} · Last seen {user.lastSeenAt ? formatDateTime(user.lastSeenAt) : "unknown"}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {user.disabledAt ? (
                    <button className="btn-secondary" disabled={busy === `enable:${user.id}`} onClick={() => void runUserAction(user.id, "enable")}>
                      Enable
                    </button>
                  ) : (
                    <button
                      className="btn-secondary"
                      disabled={user.id === currentUserId || busy === `disable:${user.id}`}
                      onClick={() => void runUserAction(user.id, "disable")}
                    >
                      Disable
                    </button>
                  )}
                  <button className="btn-secondary" disabled={busy === `reset-password:${user.id}`} onClick={() => void runUserAction(user.id, "reset-password")}>
                    Reset password
                  </button>
                </div>
              </div>
              {user.disabledAt ? <p className="mt-2 text-xs text-signal-red">Disabled {formatDateTime(user.disabledAt)}</p> : null}
            </div>
          ))}
        </div>
      </section>

      <section className="settings-card">
        <div className="mb-4 flex items-center gap-2 text-sm font-semibold text-garage-100">
          <ShieldCheck size={16} />
          Invites
        </div>
        <div className="space-y-2">
          {inviteCodes.length === 0 ? <p className="text-sm text-garage-400">No invite codes yet.</p> : null}
          {inviteCodes.map((invite) => {
            const exhausted = invite.uses >= invite.maxUses;
            const expired = Boolean(invite.expiresAt && new Date(invite.expiresAt) <= new Date());
            const inactive = Boolean(invite.revokedAt || exhausted || expired);
            return (
              <div key={invite.id} className="rounded border border-white/[0.06] bg-garage-900/70 p-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-mono text-sm font-semibold text-garage-100">{invite.code}</p>
                    <p className="mt-1 text-xs text-garage-400">
                      {invite.uses}/{invite.maxUses} used · {invite.expiresAt ? `expires ${formatDateTime(invite.expiresAt)}` : "no expiration"}
                    </p>
                    <p className={`mt-1 text-xs ${inactive ? "text-garage-400" : "text-signal-green"}`}>
                      {invite.revokedAt ? "revoked" : expired ? "expired" : exhausted ? "exhausted" : "active"}
                    </p>
                  </div>
                  <button className="btn-secondary" disabled={Boolean(invite.revokedAt) || busy === `revoke:${invite.id}`} onClick={() => void revokeInvite(invite.id)}>
                    Revoke
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

function PermissionRow({
  busy,
  icon,
  label,
  status,
  onOpen
}: {
  busy: boolean;
  icon: React.ReactNode;
  label: string;
  status: ScreenPermissionStatus;
  onOpen: () => void;
}) {
  const granted = status === "granted";
  const blocked = status === "denied" || status === "restricted";
  const statusLabel = status === "not-determined" ? "Not asked" : status.charAt(0).toUpperCase() + status.slice(1);
  const statusClass = granted ? "permission-status granted" : blocked ? "permission-status blocked" : "permission-status";

  return (
    <section className="permission-row">
      <div className="flex min-w-0 items-center gap-3">
        <div className={granted ? "permission-icon granted" : blocked ? "permission-icon blocked" : "permission-icon"}>{icon}</div>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-garage-100">{label}</p>
          <p className="text-xs text-garage-400">{statusLabel}</p>
        </div>
      </div>
      <button className="permission-toggle" disabled={busy} aria-pressed={granted} onClick={onOpen}>
        <span className={statusClass}>{busy ? "Opening" : statusLabel}</span>
        <span className={granted ? "permission-switch on" : "permission-switch"}>
          <span />
        </span>
      </button>
    </section>
  );
}

function VoiceStatus({ roomName, muted, deafened, onLeave }: { roomName: string | null; muted: boolean; deafened: boolean; onLeave: () => void }) {
  if (!roomName) return null;

  return (
    <div className="rounded border border-signal-green/30 bg-signal-green/10 p-2 text-sm">
      <div className="flex items-center gap-2 text-signal-green">
        <Radio size={15} />
        <span className="min-w-0 flex-1 truncate">{roomName}</span>
        <button className="text-garage-100" onClick={onLeave} title="Leave voice">
          <PhoneOff size={15} />
        </button>
      </div>
      <p className="mt-1 text-xs text-garage-200">{muted ? "Muted" : "Mic live"} · {deafened ? "Deafened" : "Audio live"}</p>
    </div>
  );
}

function PanelTitle({ icon, label, className = "" }: { icon: React.ReactNode; label: string; className?: string }) {
  return (
    <h3 className={`flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-garage-300 ${className}`}>
      {icon}
      {label}
    </h3>
  );
}

function IconButton({ title, active, children, onClick }: { title: string; active?: boolean; children: React.ReactNode; onClick: () => void }) {
  return (
    <button className={active ? "icon-ghost active" : "icon-ghost"} title={title} onClick={onClick}>
      {children}
    </button>
  );
}

function UserAvatar({ user, size = "sm" }: { user: Pick<PublicUser, "username" | "displayName" | "avatarUrl" | "status">; size?: "sm" | "lg" }) {
  const label = (user.displayName || user.username || "?").slice(0, 1).toUpperCase();
  return (
    <span className={size === "lg" ? "avatar avatar-lg" : "avatar"}>
      {user.avatarUrl ? <img src={user.avatarUrl} alt="" /> : label}
      <span className={user.status === "offline" ? "avatar-presence offline" : "avatar-presence"} />
    </span>
  );
}

function appendMessage(messages: ChatMessage[], message: ChatMessage) {
  if (messages.some((existing) => existing.id === message.id)) return messages;
  return [...messages, message];
}

function upsertThread(threads: DmThreadSummary[], thread: DmThreadSummary) {
  const without = threads.filter((existing) => existing.id !== thread.id);
  return [thread, ...without];
}

async function refreshDms(token: string, setDmThreads: (value: React.SetStateAction<DmThreadSummary[]>) => void) {
  const data = await apiRequest<{ threads: DmThreadSummary[] }>("/dms", { token });
  setDmThreads(data.threads);
}

function dmTitle(thread: DmThreadSummary | undefined, currentUserId: string) {
  const other = thread?.participants.find((participant) => participant.id !== currentUserId);
  return other?.displayName || other?.username || "Direct Message";
}

function formatTime(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit"
  }).format(new Date(value));
}

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit"
  }).format(new Date(value));
}
