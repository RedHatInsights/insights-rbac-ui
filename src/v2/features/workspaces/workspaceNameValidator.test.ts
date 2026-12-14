import { describe, expect, it } from 'vitest';
import type { IntlShape } from 'react-intl';
import { isUnchangedWorkspaceName, isValidWorkspaceName, workspaceNameCharacterValidator } from './workspaceNameValidator';
import messages from '../../../Messages';

const intl = {
  formatMessage: (descriptor: { defaultMessage: string }) => descriptor.defaultMessage,
} as unknown as IntlShape;

const EXPECTED_ERROR = messages.workspaceNameInvalidCharacters.defaultMessage;

describe('isValidWorkspaceName', () => {
  // These are the exact values insights-rbac asserts on in
  // tests/management/workspace/test_serializer.py, so the two stay in lockstep.
  it.each(['My Workspace', 'ws-name', 'ws_name', 'Workspace 123', 'simple'])('accepts %j, as the API does', (name) => {
    expect(isValidWorkspaceName(name)).toBe(true);
  });

  it.each(['ws@name', 'ws#name', 'ws!name', 'ws.name', 'ws/name'])('rejects %j, as the API does', (name) => {
    expect(isValidWorkspaceName(name)).toBe(false);
  });

  it('rejects the example from the bug report', () => {
    expect(isValidWorkspaceName('test.names-and*special_characters')).toBe(false);
  });

  // Python's \w is Unicode-aware, so a naive [a-zA-Z0-9_] would be stricter than the API and
  // block names it would accept.
  it.each(['Münich', '東京', 'Zürich Workspace'])('accepts non-ASCII letters in %j', (name) => {
    expect(isValidWorkspaceName(name)).toBe(true);
  });
});

describe('isUnchangedWorkspaceName', () => {
  it('is true only when the value matches the original exactly', () => {
    expect(isUnchangedWorkspaceName('ws.legacy', 'ws.legacy')).toBe(true);
    expect(isUnchangedWorkspaceName('ws.legacy', 'something else')).toBe(false);
  });

  it('is false when there is no original, so creation is never grandfathered', () => {
    expect(isUnchangedWorkspaceName('ws.legacy', undefined)).toBe(false);
  });
});

describe('workspaceNameCharacterValidator', () => {
  it('returns no error for a valid name', () => {
    expect(workspaceNameCharacterValidator(intl)('My Workspace')).toBeUndefined();
  });

  it('returns the error for an invalid name', () => {
    expect(workspaceNameCharacterValidator(intl)('ws@name')).toBe(EXPECTED_ERROR);
  });

  it('defers empty values to the REQUIRED validator rather than double-reporting', () => {
    expect(workspaceNameCharacterValidator(intl)('')).toBeUndefined();
  });

  describe('grandfathering on edit', () => {
    it('allows a legacy name to be saved unchanged', () => {
      expect(workspaceNameCharacterValidator(intl, 'ws.legacy')('ws.legacy')).toBeUndefined();
    });

    it('still rejects a legacy name once it is edited into another invalid one', () => {
      expect(workspaceNameCharacterValidator(intl, 'ws.legacy')('ws.legacy.v2')).toBe(EXPECTED_ERROR);
    });

    it('accepts a legacy name corrected to a valid one', () => {
      expect(workspaceNameCharacterValidator(intl, 'ws.legacy')('ws legacy')).toBeUndefined();
    });

    it('does not grandfather when creating, even for an identical string', () => {
      expect(workspaceNameCharacterValidator(intl)('ws.legacy')).toBe(EXPECTED_ERROR);
    });
  });
});
