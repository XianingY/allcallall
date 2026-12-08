import { useRef, useEffect, useCallback, useState } from "react";
import {
  RTCPeerConnection,
  MediaStream,
  type MediaStreamTrack,
  type RTCIceCandidate,
  type RTCSessionDescription,
} from "react-native-webrtc";

export interface WebRTCIceServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export type SessionDescriptionLike =
  | RTCSessionDescription
  | { type: string; sdp?: string };

export type IceCandidateLike =
  | RTCIceCandidate
  | { candidate: string; sdpMid?: string | null; sdpMLineIndex?: number | null };

interface WebRTCConfig {
  iceServers: WebRTCIceServerConfig[];
  onOfferCreated: (offer: SessionDescriptionLike) => void;
  onAnswerCreated: (answer: SessionDescriptionLike) => void;
  onIceCandidate: (candidate: IceCandidateLike) => void;
  onRemoteStream?: (stream: MediaStream) => void;
  onConnectionStateChange?: (state: string) => void;
}

interface WebRTCHook {
  peerConnection: RTCPeerConnection | null;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  connectionState: string;
  createOffer: () => Promise<void>;
  createAnswer: (offer: SessionDescriptionLike) => Promise<void>;
  setRemoteDescription: (desc: SessionDescriptionLike) => Promise<void>;
  addIceCandidate: (candidate: IceCandidateLike) => Promise<void>;
  addLocalStream: (stream: MediaStream) => void;
  removeLocalStream: () => void;
  close: () => void;
}

export function useWebRTC(config: WebRTCConfig): WebRTCHook {
  const {
    iceServers,
    onOfferCreated,
    onAnswerCreated,
    onIceCandidate,
    onRemoteStream,
    onConnectionStateChange,
  } = config;
  const peerConnectionRef = useRef<RTCPeerConnection | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [connectionState, setConnectionState] = useState<string>("new");

  useEffect(() => {
    const pc = new RTCPeerConnection({
      iceServers,
    });

    pc.addEventListener("icecandidate", (event) => {
      if (event.candidate) {
        onIceCandidate(event.candidate);
      }
    });

    pc.addEventListener("track", (event) => {
      if (event.streams && event.streams[0]) {
        setRemoteStream(event.streams[0]);
        onRemoteStream?.(event.streams[0]);
      }
    });

    pc.addEventListener("connectionstatechange", () => {
      setConnectionState(pc.connectionState);
      onConnectionStateChange?.(pc.connectionState);
    });

    peerConnectionRef.current = pc;

    return () => {
      pc.close();
      peerConnectionRef.current = null;
    };
  }, [iceServers, onIceCandidate, onRemoteStream, onConnectionStateChange]);

  const createOffer = useCallback(async () => {
    const pc = peerConnectionRef.current;
    if (!pc) return;

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    onOfferCreated(offer);
  }, [onOfferCreated]);

  const createAnswer = useCallback(
    async (offer: SessionDescriptionLike) => {
      const pc = peerConnectionRef.current;
      if (!pc) return;

      await pc.setRemoteDescription(offer as RTCSessionDescription);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      onAnswerCreated(answer);
    },
    [onAnswerCreated],
  );

  const setRemoteDescription = useCallback(
    async (desc: SessionDescriptionLike) => {
      const pc = peerConnectionRef.current;
      if (!pc) return;

      await pc.setRemoteDescription(desc as RTCSessionDescription);
    },
    [],
  );

  const addIceCandidate = useCallback(async (candidate: IceCandidateLike) => {
    const pc = peerConnectionRef.current;
    if (!pc) return;

    await pc.addIceCandidate(candidate as RTCIceCandidate);
  }, []);

  const addLocalStream = useCallback((stream: MediaStream) => {
    const pc = peerConnectionRef.current;
    if (!pc) return;

    stream.getTracks().forEach((track: MediaStreamTrack) => {
      pc.addTrack(track, stream);
    });
    setLocalStream(stream);
  }, []);

  const removeLocalStream = useCallback(() => {
    const pc = peerConnectionRef.current;
    if (!pc || !localStream) return;

    localStream.getTracks().forEach((track: MediaStreamTrack) => {
      track.stop();
      const senders = pc.getSenders();
      const sender = senders.find((s) => s.track === track);
      if (sender) {
        pc.removeTrack(sender);
      }
    });
    setLocalStream(null);
  }, [localStream]);

  const close = useCallback(() => {
    const pc = peerConnectionRef.current;
    if (pc) {
      pc.close();
      peerConnectionRef.current = null;
    }
    setLocalStream(null);
    setRemoteStream(null);
    setConnectionState("closed");
  }, []);

  return {
    peerConnection: peerConnectionRef.current,
    localStream,
    remoteStream,
    connectionState,
    createOffer,
    createAnswer,
    setRemoteDescription,
    addIceCandidate,
    addLocalStream,
    removeLocalStream,
    close,
  };
}
