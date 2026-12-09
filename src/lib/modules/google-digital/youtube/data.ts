import { WorkspaceError } from '@/lib/modules/google-workspace/errors';

import { queryString, requestDigitalJson, type DigitalTransport } from '../http';
import type { YouTubeChannel, YouTubeComment, YouTubePlaylist, YouTubeVideo } from '../types';

const API = 'https://www.googleapis.com/youtube/v3';

interface ListResponse<T> {
  items?: T[];
  nextPageToken?: string;
}

interface ChannelResource {
  id?: string;
  snippet?: {
    title?: string;
    description?: string;
    publishedAt?: string;
    thumbnails?: { default?: { url?: string } };
  };
  contentDetails?: { relatedPlaylists?: { uploads?: string } };
  statistics?: {
    viewCount?: string;
    subscriberCount?: string;
    hiddenSubscriberCount?: boolean;
    videoCount?: string;
  };
}

interface VideoResource {
  id?: string;
  snippet?: {
    channelId?: string;
    title?: string;
    description?: string;
    tags?: string[];
    publishedAt?: string;
    categoryId?: string;
    thumbnails?: { default?: { url?: string } };
  };
  contentDetails?: { duration?: string };
  status?: { privacyStatus?: string };
  statistics?: {
    viewCount?: string;
    likeCount?: string;
    commentCount?: string;
  };
}

interface PlaylistResource {
  id?: string;
  snippet?: {
    title?: string;
    description?: string;
    publishedAt?: string;
  };
  status?: { privacyStatus?: string };
  contentDetails?: { itemCount?: number };
}

interface PlaylistItemResource {
  id?: string;
  snippet?: { resourceId?: { videoId?: string } };
}

interface CommentThreadResource {
  id?: string;
  snippet?: {
    videoId?: string;
    topLevelComment?: {
      id?: string;
      snippet?: {
        authorDisplayName?: string;
        textDisplay?: string;
        likeCount?: number;
        publishedAt?: string;
        moderationStatus?: string;
      };
    };
  };
}

interface CommentResource {
  id?: string;
  snippet?: {
    videoId?: string;
    authorDisplayName?: string;
    textDisplay?: string;
    likeCount?: number;
    publishedAt?: string;
    moderationStatus?: string;
  };
}

function numberValue(value: string | undefined): number | null {
  if (value === undefined) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function channel(resource: ChannelResource): YouTubeChannel {
  if (!resource.id)
    throw new WorkspaceError({
      code: 'provider_unavailable',
      status: 502,
      message: 'YouTube returned a channel without an id.',
      providerCode: 'invalid_provider_response',
      serviceId: 'google-youtube',
    });
  return {
    id: resource.id,
    title: resource.snippet?.title ?? '',
    description: resource.snippet?.description ?? '',
    publishedAt: resource.snippet?.publishedAt ?? null,
    thumbnailUrl: resource.snippet?.thumbnails?.default?.url ?? null,
    uploadsPlaylistId: resource.contentDetails?.relatedPlaylists?.uploads ?? null,
    statistics: {
      viewCount: numberValue(resource.statistics?.viewCount),
      subscriberCount: numberValue(resource.statistics?.subscriberCount),
      hiddenSubscriberCount: resource.statistics?.hiddenSubscriberCount === true,
      videoCount: numberValue(resource.statistics?.videoCount),
    },
    observedAt: new Date().toISOString(),
  };
}

function video(resource: VideoResource): YouTubeVideo {
  if (!resource.id)
    throw new WorkspaceError({
      code: 'provider_unavailable',
      status: 502,
      message: 'YouTube returned a video without an id.',
      providerCode: 'invalid_provider_response',
      serviceId: 'google-youtube',
    });
  return {
    id: resource.id,
    channelId: resource.snippet?.channelId ?? null,
    title: resource.snippet?.title ?? '',
    description: resource.snippet?.description ?? '',
    tags: resource.snippet?.tags ?? [],
    publishedAt: resource.snippet?.publishedAt ?? null,
    thumbnailUrl: resource.snippet?.thumbnails?.default?.url ?? null,
    categoryId: resource.snippet?.categoryId ?? null,
    duration: resource.contentDetails?.duration ?? null,
    privacyStatus: resource.status?.privacyStatus ?? null,
    statistics: {
      viewCount: numberValue(resource.statistics?.viewCount),
      likeCount: numberValue(resource.statistics?.likeCount),
      commentCount: numberValue(resource.statistics?.commentCount),
    },
    observedAt: new Date().toISOString(),
  };
}

export interface YouTubeDataAdapter {
  channels(
    token: string,
    input?: { channelId?: string; pageToken?: string; maxResults?: number },
  ): Promise<{ items: YouTubeChannel[]; nextPageToken: string | null }>;
  videos(token: string, ids: string[]): Promise<YouTubeVideo[]>;
  playlists(
    token: string,
    input?: { pageToken?: string; maxResults?: number },
  ): Promise<{ items: YouTubePlaylist[]; nextPageToken: string | null }>;
  playlistItems(
    token: string,
    input: { playlistId: string; pageToken?: string; maxResults?: number },
  ): Promise<{ items: { id: string; videoId: string | null }[]; nextPageToken: string | null }>;
  comments(
    token: string,
    input: { videoId: string; pageToken?: string; maxResults?: number },
  ): Promise<{ items: YouTubeComment[]; nextPageToken: string | null }>;
  updateVideo(
    token: string,
    input: {
      videoId: string;
      title: string;
      description?: string;
      tags?: string[];
      categoryId?: string;
    },
  ): Promise<YouTubeVideo>;
  addPlaylistItem(
    token: string,
    input: { playlistId: string; videoId: string },
  ): Promise<{ playlistItemId: string; videoId: string }>;
  removePlaylistItem(token: string, playlistItemId: string): Promise<void>;
  playlistItemForVideo(
    token: string,
    input: { playlistId: string; videoId: string },
  ): Promise<{ id: string; videoId: string | null } | null>;
  moderateComment(
    token: string,
    input: { commentId: string; moderationStatus: 'published' | 'heldForReview' | 'rejected' },
  ): Promise<YouTubeComment>;
  comment(token: string, commentId: string): Promise<YouTubeComment>;
}

export function createYouTubeDataAdapter(transport: DigitalTransport): YouTubeDataAdapter {
  async function channels(
    token: string,
    input: { channelId?: string; pageToken?: string; maxResults?: number } = {},
  ) {
    const query = queryString({
      part: 'snippet,statistics,contentDetails',
      ...(input.channelId ? { id: input.channelId } : { mine: true }),
      maxResults: Math.min(50, Math.max(1, input.maxResults ?? 25)),
      ...(input.pageToken ? { pageToken: input.pageToken } : {}),
    });
    const response = await requestDigitalJson<ListResponse<ChannelResource>>(
      transport,
      {
        method: 'GET',
        url: `${API}/channels?${query}`,
        headers: { authorization: `Bearer ${token}` },
      },
      'google-youtube',
    );
    return {
      items: (response.items ?? []).map(channel),
      nextPageToken: response.nextPageToken ?? null,
    };
  }

  async function videos(token: string, ids: string[]) {
    if (ids.length === 0) return [];
    const query = queryString({
      part: 'snippet,statistics,contentDetails,status',
      id: ids.slice(0, 50).join(','),
      maxResults: Math.min(50, ids.length),
    });
    const response = await requestDigitalJson<ListResponse<VideoResource>>(
      transport,
      {
        method: 'GET',
        url: `${API}/videos?${query}`,
        headers: { authorization: `Bearer ${token}` },
      },
      'google-youtube',
    );
    return (response.items ?? []).map(video);
  }

  async function playlists(token: string, input: { pageToken?: string; maxResults?: number } = {}) {
    const query = queryString({
      part: 'snippet,status,contentDetails',
      mine: true,
      maxResults: Math.min(50, Math.max(1, input.maxResults ?? 25)),
      ...(input.pageToken ? { pageToken: input.pageToken } : {}),
    });
    const response = await requestDigitalJson<ListResponse<PlaylistResource>>(
      transport,
      {
        method: 'GET',
        url: `${API}/playlists?${query}`,
        headers: { authorization: `Bearer ${token}` },
      },
      'google-youtube',
    );
    return {
      items: (response.items ?? []).map((resource) => ({
        id: resource.id ?? '',
        title: resource.snippet?.title ?? '',
        description: resource.snippet?.description ?? '',
        itemCount: resource.contentDetails?.itemCount ?? null,
        privacyStatus: resource.status?.privacyStatus ?? null,
        publishedAt: resource.snippet?.publishedAt ?? null,
        observedAt: new Date().toISOString(),
      })),
      nextPageToken: response.nextPageToken ?? null,
    };
  }

  async function playlistItems(
    token: string,
    input: { playlistId: string; pageToken?: string; maxResults?: number },
  ) {
    const query = queryString({
      part: 'snippet',
      playlistId: input.playlistId,
      maxResults: Math.min(50, Math.max(1, input.maxResults ?? 25)),
      ...(input.pageToken ? { pageToken: input.pageToken } : {}),
    });
    const response = await requestDigitalJson<ListResponse<PlaylistItemResource>>(
      transport,
      {
        method: 'GET',
        url: `${API}/playlistItems?${query}`,
        headers: { authorization: `Bearer ${token}` },
      },
      'google-youtube',
    );
    return {
      items: (response.items ?? []).map((resource) => ({
        id: resource.id ?? '',
        videoId: resource.snippet?.resourceId?.videoId ?? null,
      })),
      nextPageToken: response.nextPageToken ?? null,
    };
  }

  async function comments(
    token: string,
    input: { videoId: string; pageToken?: string; maxResults?: number },
  ) {
    const query = queryString({
      part: 'snippet',
      videoId: input.videoId,
      maxResults: Math.min(100, Math.max(1, input.maxResults ?? 50)),
      ...(input.pageToken ? { pageToken: input.pageToken } : {}),
    });
    const response = await requestDigitalJson<ListResponse<CommentThreadResource>>(
      transport,
      {
        method: 'GET',
        url: `${API}/commentThreads?${query}`,
        headers: { authorization: `Bearer ${token}` },
      },
      'google-youtube',
    );
    return {
      items: (response.items ?? []).map((resource) => {
        const comment = resource.snippet?.topLevelComment;
        const snippet = comment?.snippet;
        return {
          id: comment?.id ?? resource.id ?? '',
          videoId: resource.snippet?.videoId ?? null,
          authorDisplayName: snippet?.authorDisplayName ?? null,
          text: snippet?.textDisplay ?? '',
          likeCount: snippet?.likeCount ?? null,
          publishedAt: snippet?.publishedAt ?? null,
          moderationStatus: snippet?.moderationStatus ?? null,
          observedAt: new Date().toISOString(),
        };
      }),
      nextPageToken: response.nextPageToken ?? null,
    };
  }

  async function updateVideo(
    token: string,
    input: {
      videoId: string;
      title: string;
      description?: string;
      tags?: string[];
      categoryId?: string;
    },
  ) {
    const body = {
      id: input.videoId,
      snippet: {
        title: input.title,
        ...(input.description === undefined ? {} : { description: input.description }),
        ...(input.tags === undefined ? {} : { tags: input.tags }),
        ...(input.categoryId === undefined ? {} : { categoryId: input.categoryId }),
      },
    };
    const response = await requestDigitalJson<VideoResource>(
      transport,
      {
        method: 'PUT',
        url: `${API}/videos?part=snippet`,
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      },
      'google-youtube',
    );
    return video(response);
  }

  async function addPlaylistItem(token: string, input: { playlistId: string; videoId: string }) {
    const response = await requestDigitalJson<PlaylistItemResource>(
      transport,
      {
        method: 'POST',
        url: `${API}/playlistItems?part=snippet`,
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({
          snippet: {
            playlistId: input.playlistId,
            resourceId: { kind: 'youtube#video', videoId: input.videoId },
          },
        }),
      },
      'google-youtube',
    );
    return { playlistItemId: response.id ?? '', videoId: input.videoId };
  }

  async function removePlaylistItem(token: string, playlistItemId: string): Promise<void> {
    await requestDigitalJson<unknown>(
      transport,
      {
        method: 'DELETE',
        url: `${API}/playlistItems?${queryString({ id: playlistItemId })}`,
        headers: { authorization: `Bearer ${token}` },
      },
      'google-youtube',
      { allowEmpty: true },
    );
  }

  async function playlistItemForVideo(
    token: string,
    input: { playlistId: string; videoId: string },
  ) {
    const query = queryString({
      part: 'snippet',
      playlistId: input.playlistId,
      videoId: input.videoId,
      maxResults: 10,
    });
    const response = await requestDigitalJson<ListResponse<PlaylistItemResource>>(
      transport,
      {
        method: 'GET',
        url: `${API}/playlistItems?${query}`,
        headers: { authorization: `Bearer ${token}` },
      },
      'google-youtube',
    );
    const item = response.items?.[0];
    return item ? { id: item.id ?? '', videoId: item.snippet?.resourceId?.videoId ?? null } : null;
  }

  async function moderateComment(
    token: string,
    input: { commentId: string; moderationStatus: 'published' | 'heldForReview' | 'rejected' },
  ) {
    const query = queryString({
      id: input.commentId,
      moderationStatus: input.moderationStatus,
    });
    await requestDigitalJson<unknown>(
      transport,
      {
        method: 'POST',
        url: `${API}/comments/setModerationStatus?${query}`,
        headers: { authorization: `Bearer ${token}` },
      },
      'google-youtube',
      { allowEmpty: true },
    );
    return comment(token, input.commentId);
  }

  async function comment(token: string, commentId: string) {
    const query = queryString({ part: 'snippet', id: commentId });
    const response = await requestDigitalJson<ListResponse<CommentResource>>(
      transport,
      {
        method: 'GET',
        url: `${API}/comments?${query}`,
        headers: { authorization: `Bearer ${token}` },
      },
      'google-youtube',
    );
    const resource = response.items?.[0];
    if (!resource) {
      throw new WorkspaceError({
        code: 'not_found',
        status: 404,
        message: 'YouTube did not return the requested comment.',
        publicMessage: 'That YouTube comment was not found or is not accessible.',
        providerCode: 'comment_not_found',
        serviceId: 'google-youtube',
      });
    }
    return {
      id: resource.id ?? commentId,
      videoId: resource.snippet?.videoId ?? null,
      authorDisplayName: resource.snippet?.authorDisplayName ?? null,
      text: resource.snippet?.textDisplay ?? '',
      likeCount: resource.snippet?.likeCount ?? null,
      publishedAt: resource.snippet?.publishedAt ?? null,
      moderationStatus: resource.snippet?.moderationStatus ?? null,
      observedAt: new Date().toISOString(),
    };
  }

  return {
    channels,
    videos,
    playlists,
    playlistItems,
    comments,
    updateVideo,
    addPlaylistItem,
    removePlaylistItem,
    playlistItemForVideo,
    moderateComment,
    comment,
  };
}
