import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import React from 'react';
import { Blocks } from '../src/pages/Blocks.js';
import { Tags } from '../src/pages/Tags.js';
import { Categories } from '../src/pages/Categories.js';
import { Panels } from '../src/pages/Panels.js';

const GUILD_ID = '123456789012345678';

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as any;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Thai page strings that bypassed the dictionaries (KF)', () => {
  it('renders Blocks labels and placeholders in Thai', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (String(url).includes('/blocks')) {
          return jsonResponse([
            {
              id: 'block-1',
              userId: '222222222222222222',
              reason: 'เหตุผลทดสอบ',
              createdAt: '2026-01-01T00:00:00.000Z',
            },
          ]);
        }
        return jsonResponse({}, 404);
      })
    );

    render(<Blocks guildId={GUILD_ID} locale="th" />);

    await screen.findByText('222222222222222222');
    expect(screen.queryByText('Actions')).toBeNull();
    expect(screen.getByText('จัดการ')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /เพิ่มการบล็อก/ }));
    expect(screen.queryByPlaceholderText('e.g. 123456789012345678')).toBeNull();
    expect(screen.queryByPlaceholderText('Reason for blocking...')).toBeNull();
    expect(screen.getByPlaceholderText('เช่น 123456789012345678')).toBeTruthy();
    expect(screen.getByPlaceholderText('เหตุผลในการบล็อก...')).toBeTruthy();
  });

  it('renders Tags labels and placeholders in Thai', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (String(url).includes('/tags')) {
          return jsonResponse([
            { id: 'tag-1', name: 'rule-tag', content: 'ข้อความทดสอบ' },
          ]);
        }
        return jsonResponse({}, 404);
      })
    );

    render(<Tags guildId={GUILD_ID} locale="th" />);

    await screen.findByText('rule-tag');
    expect(screen.queryByText('Actions')).toBeNull();
    expect(screen.getByText('จัดการ')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /สร้างแท็ก/ }));
    expect(screen.queryByPlaceholderText('e.g. faq-rules')).toBeNull();
    expect(screen.queryByPlaceholderText('Tag response text...')).toBeNull();
    expect(screen.getByPlaceholderText('เช่น faq-rules')).toBeTruthy();
    expect(screen.getByPlaceholderText('ข้อความตอบกลับของแท็ก...')).toBeTruthy();
  });

  it('renders the Categories actions heading in Thai', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const urlStr = String(url);
        if (urlStr.includes('/categories')) {
          return jsonResponse([
            {
              id: 'cat-1',
              name: 'General Support',
              emoji: '🎫',
              staffRoleIds: [],
              mode: 'thread',
              parentChannelId: '111',
              createdAt: '2026-01-01',
            },
          ]);
        }
        if (urlStr.includes('/game-servers')) return jsonResponse([]);
        if (urlStr.includes('/discord/channels')) return jsonResponse([]);
        if (urlStr.includes('/discord/roles')) return jsonResponse([]);
        return jsonResponse({}, 404);
      })
    );

    render(<Categories guildId={GUILD_ID} locale="th" />);

    await screen.findByText('General Support');
    expect(screen.queryByText('Actions')).toBeNull();
    expect(screen.getByText('จัดการ')).toBeTruthy();
  });

  it('renders Panels chrome, preview and fallback labels in Thai', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const urlStr = String(url);
        if (urlStr.includes('/panels')) {
          return jsonResponse([
            {
              id: 'panel-1',
              guildId: GUILD_ID,
              channelId: 'chan-1',
              embed: {
                title: '',
                description: null,
                color: null,
                footer: null,
                imageUrl: null,
              },
              kind: 'buttons',
              buttons: [],
              createdAt: '2026-01-01T00:00:00Z',
            },
          ]);
        }
        if (urlStr.includes('/categories')) {
          return jsonResponse([
            {
              id: 'cat-1',
              name: 'General Support',
              emoji: '🎫',
              staffRoleIds: [],
              mode: 'thread',
              parentChannelId: '111',
              createdAt: '2026-01-01',
            },
          ]);
        }
        if (urlStr.includes('/discord/channels')) {
          return jsonResponse([
            { id: 'chan-1', name: 'ticket-drop', type: 0, parentId: null, position: 0 },
          ]);
        }
        return jsonResponse({}, 404);
      })
    );

    render(<Panels guildId={GUILD_ID} locale="th" />);

    await waitFor(() => {
      expect(screen.getByTestId('panel-title-input')).toBeTruthy();
    });

    fireEvent.change(screen.getByTestId('panel-image-input'), {
      target: { value: 'https://example.com/banner.png' },
    });

    expect(screen.queryByText('Untitled Panel')).toBeNull();
    expect(screen.getByText('พาเนลไม่มีชื่อ')).toBeTruthy();
    expect(screen.queryByText(/Channel:/)).toBeNull();
    expect(screen.getByText(/ช่อง:/)).toBeTruthy();
    expect(screen.queryByText('Nakara Bot')).toBeNull();
    expect(screen.getByText('บอทนาคาระ')).toBeTruthy();
    expect(screen.queryByText('APP')).toBeNull();
    expect(screen.getByText('แอป')).toBeTruthy();
    expect(screen.queryByAltText('Embed Preview')).toBeNull();
    expect(screen.getByAltText('ตัวอย่าง Embed')).toBeTruthy();
    expect(screen.queryByText('Button #1')).toBeNull();
    expect(screen.getByText('ปุ่ม #1')).toBeTruthy();
  });
});
