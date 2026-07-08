import { Room, RoomEvent, Track } from "livekit-client";
import type { LocalParticipant, RemoteParticipant, TrackPublication } from "livekit-client";

export interface MediaParticipant {
  id: string;
  name: string;
  isLocal: boolean;
  isSpeaking: boolean;
  cameraTrackSid?: string;
  screenTrackSid?: string;
  audioTrackSid?: string;
  participant: LocalParticipant | RemoteParticipant;
}

export function makeRoom() {
  return new Room({
    adaptiveStream: true,
    dynacast: true
  });
}

export function collectParticipants(room: Room): MediaParticipant[] {
  const local = room.localParticipant;
  const participants: MediaParticipant[] = [
    {
      id: local.identity,
      name: local.name || "You",
      isLocal: true,
      isSpeaking: local.isSpeaking,
      cameraTrackSid: findVideoTrackSid(local.trackPublications, Track.Source.Camera),
      screenTrackSid: findVideoTrackSid(local.trackPublications, Track.Source.ScreenShare),
      audioTrackSid: findAudioTrackSid(local.trackPublications),
      participant: local
    }
  ];

  for (const participant of room.remoteParticipants.values()) {
    if (participants.some((existing) => existing.id === participant.identity)) continue;
    participants.push({
      id: participant.identity,
      name: participant.name || participant.identity,
      isLocal: false,
      isSpeaking: participant.isSpeaking,
      cameraTrackSid: findVideoTrackSid(participant.trackPublications, Track.Source.Camera),
      screenTrackSid: findVideoTrackSid(participant.trackPublications, Track.Source.ScreenShare),
      audioTrackSid: findAudioTrackSid(participant.trackPublications),
      participant
    });
  }

  return participants;
}

export function attachRoomListeners(room: Room, onChange: () => void) {
  const events = [
    RoomEvent.ParticipantConnected,
    RoomEvent.ParticipantDisconnected,
    RoomEvent.TrackPublished,
    RoomEvent.TrackUnpublished,
    RoomEvent.TrackSubscribed,
    RoomEvent.TrackUnsubscribed,
    RoomEvent.TrackMuted,
    RoomEvent.TrackUnmuted,
    RoomEvent.LocalTrackPublished,
    RoomEvent.LocalTrackUnpublished,
    RoomEvent.ActiveSpeakersChanged,
    RoomEvent.AudioPlaybackStatusChanged,
    RoomEvent.ConnectionStateChanged,
    RoomEvent.Disconnected
  ];

  for (const event of events) {
    room.on(event, onChange);
  }

  return () => {
    for (const event of events) {
      room.off(event, onChange);
    }
  };
}

function findAudioTrackSid(publications: Map<string, TrackPublication>) {
  for (const publication of publications.values()) {
    if (publication.kind === Track.Kind.Audio && publication.trackSid) {
      return publication.trackSid;
    }
  }

  return undefined;
}

function findVideoTrackSid(publications: Map<string, TrackPublication>, source: Track.Source) {
  for (const publication of publications.values()) {
    if (publication.kind === Track.Kind.Video && publication.source === source && publication.trackSid) {
      return publication.trackSid;
    }
  }

  return undefined;
}
