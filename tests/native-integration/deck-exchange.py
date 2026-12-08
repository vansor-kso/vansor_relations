#!/usr/bin/env python3
"""Verify native Deck round trips using the actual JS adapter and an isolated board."""

from __future__ import annotations

import argparse
import http.cookiejar
import json
import socket
import subprocess
import tempfile
import time
import uuid
from pathlib import Path

from integrations import deck
from run import Client

ROOT = Path(__file__).resolve().parents[2]


def adapter(client: Client, action: str, **parameters):
    """Pass ephemeral session data only through stdin; never persist or print it."""
    jar = next(handler.cookiejar for handler in client.http.handlers if hasattr(handler, 'cookiejar'))
    cookie = '; '.join(f'{item.name}={item.value}' for item in jar)
    payload = dict(base=client.base, token=client.token, cookie=cookie, workspace=client.workspace, action=action, **parameters)
    result = subprocess.run(['node', 'tests/native-integration/deck-adapter.mjs'], input=json.dumps(payload), text=True, capture_output=True, cwd=ROOT, timeout=90)
    assert result.stdout, 'Deck adapter did not return a result'
    output = json.loads(result.stdout)
    assert output['ok'], f'Deck adapter {action} failed: {output.get("error")}'
    return output['result']


def run(base: str, credentials: dict) -> dict:
    """Use fictional isolated tasks and a new board, leaving review data unchanged."""
    checks = []

    def passed(name):
        checks.append(name)
        print('PASS', name, flush=True)

    client, viewer = Client(base), Client(base)
    client.login('admin', credentials['admin'])
    viewer_name = 'viewer' if 'viewer' in credentials else 'vansor-review'
    viewer.login(viewer_name, credentials[viewer_name])
    suffix = uuid.uuid4().hex[:8]
    workspace = client.ok('POST', '/workspaces', {'name': 'Deck round-trip ' + suffix}, statuses=(201,))['workspace']
    client.workspace = viewer.workspace = workspace['id']
    app_version = client.ok('GET', '/bootstrap')['version']
    client.ok('POST', '/members', {'userId': viewer_name, 'role': 'viewer'}, statuses=(200, 201))
    board = deck(client, 'POST', '/boards', {'title': 'Deck exchange ' + suffix, 'color': '0082c9'})
    deck(client, 'POST', f'/boards/{board["id"]}/acl', {'type': 0, 'participant': viewer_name, 'permissionEdit': True, 'permissionShare': False, 'permissionManage': False})
    stack = deck(client, 'POST', f'/boards/{board["id"]}/stacks', {'title': 'Prepare', 'order': 0})
    parent = client.ok('POST', '/records', {'kind': 'organization', 'name': 'Fictional maritime partner', 'data': {}}, statuses=(201,))['record']
    task = client.ok('POST', '/records', {'kind': 'task', 'name': 'Fictional Deck proposal', 'tags': ['Maritime', '2027'], 'data': {
        'description': 'Prepare a fictional proposal.\n\nhttps://example.invalid/brief', 'relatedId': parent['id'],
        'startAt': '2027-01-02T09:00:00Z', 'dueAt': '2027-01-06T15:00:00+01:00', 'assigneeId': 'admin', 'assigneeIds': ['admin', viewer_name],
    }}, statuses=(201,))['record']
    connected = adapter(client, 'connect', recordId=task['id'], boardId=board['id'], stackId=stack['id'])
    task = connected['record']
    card_id = connected['connection']['cardId']
    card_path = f'/boards/{board["id"]}/stacks/{stack["id"]}/cards/{card_id}'
    card = deck(client, 'GET', card_path)
    assert sorted(label['title'] for label in card['labels']) == ['2027', 'Maritime']
    assert sorted(item['participant']['uid'] for item in card['assignedUsers']) == sorted(['admin', viewer_name])
    assert card['duedate'].startswith('2027-01-06T14:00:00') and card['startdate'].startswith('2027-01-02T09:00:00')
    assert task['id'] in card['description'] and 'example.invalid/brief' in card['description']
    passed('Relations creates a real Deck card with labels, two users, exact start/deadline and source links')

    before_count = client.ok('GET', '/records?kind=task')['total']
    reimported = adapter(client, 'import', boardId=board['id'], stackId=stack['id'], cardId=card_id)
    assert reimported['status'] == 'existing' and reimported['record']['id'] == task['id']
    assert client.ok('GET', '/records?kind=task')['total'] == before_count
    # Existing connections made before stable task source metadata are recognized too.
    task = reimported['record']; task['data']['customFields'].pop('deckSource')
    task = client.ok('PUT', '/records/' + task['id'], task)['record']
    recovered_binding = adapter(client, 'import', boardId=board['id'], stackId=stack['id'], cardId=card_id)
    task = recovered_binding['record']
    assert task['id'] == reimported['record']['id'] and task['data']['customFields']['deckSource']
    assert client.ok('GET', '/records?kind=task')['total'] == before_count
    passed('Reimporting an exported or legacy-bound card reuses the existing Relations task')

    client.ok('POST', '/members', {'userId': viewer_name, 'role': 'editor'}, statuses=(200, 201))
    other_user = adapter(viewer, 'import', boardId=board['id'], stackId=stack['id'], cardId=card_id)
    assert other_user['record']['id'] == task['id'] and other_user['status'] == 'existing'
    assert other_user['record']['ownerId'] == 'admin' and client.ok('GET', '/records?kind=task')['total'] == before_count
    client.ok('POST', '/members', {'userId': viewer_name, 'role': 'viewer'}, statuses=(200, 201))
    passed('Another authorized workspace member reuses the shared exported task without changing ownership')

    all_day = client.ok('POST', '/records', {'kind': 'task', 'name': 'All-day proposal deadline', 'data': {'startAt': '2027-03-01', 'dueAt': '2027-03-05'}}, statuses=(201,))['record']
    all_day_link = adapter(client, 'connect', recordId=all_day['id'], boardId=board['id'], stackId=stack['id'])
    all_day = all_day_link['record']
    assert all_day['data']['startAt'] == '2027-03-01' and all_day['data']['dueAt'] == '2027-03-05'
    all_day_path = f'/boards/{board["id"]}/stacks/{stack["id"]}/cards/{all_day_link["connection"]["cardId"]}'
    all_day_card = deck(client, 'GET', all_day_path)
    deck(client, 'PUT', all_day_path, {'title': 'Updated all-day title', 'type': 'plain', 'owner': 'admin', 'description': all_day_card['description'], 'order': 0,
        'startdate': all_day_card['startdate'], 'duedate': all_day_card['duedate'], 'done': None})
    all_day_result = adapter(client, 'sync', recordId=all_day['id'])
    assert all_day_result['changed'] and all_day_result['record']['name'] == 'Updated all-day title'
    assert all_day_result['record']['data']['startAt'] == '2027-03-01' and all_day_result['record']['data']['dueAt'] == '2027-03-05'
    passed('Connecting and pulling title-only Deck edits preserve all-day schedule precision')

    selected_task = client.ok('POST', '/records', {'kind': 'task', 'name': 'Checkbox order regression', 'data': {'dueAt': '2027-01-15'}}, statuses=(201,))['record']
    selected_result = adapter(client, 'connect', recordId=selected_task['id'], boardId=board['id'], stackId=stack['id'], options={
        'tags': ['To review', '2027', 'Review demo'], 'assignees': [viewer_name, 'admin', viewer_name],
    })
    assert selected_result['status'] == 'synced'
    assert sorted(selected_result['record']['tags']) == ['2027', 'Review demo', 'To review']
    assert selected_result['record']['data']['assigneeIds'] == sorted(['admin', viewer_name])
    assert selected_result['record']['data']['dueAt'] == '2027-01-15'
    passed('Unsorted checkbox tags and users create a complete card without a false partial-write error')
    selected_retry = adapter(client, 'connect', recordId=selected_task['id'], boardId=board['id'], stackId=stack['id'], options={
        'tags': ['To review', '2027', 'Review demo'], 'assignees': [viewer_name, 'admin'],
    })
    assert selected_retry['connection']['cardId'] == selected_result['connection']['cardId']
    assert not selected_retry['changed']
    passed('Retrying an already labelled and assigned card hydrates its full details without a false conflict')

    task['name'] = 'Revised fictional proposal'; task['tags'] = ['Updated']
    task['data']['dueAt'] = '2027-01-12T12:30:00Z'; task['data']['assigneeId'] = viewer_name; task['data']['assigneeIds'] = [viewer_name]
    task = client.ok('PUT', '/records/' + task['id'], task)['record']
    outward = adapter(client, 'sync', recordId=task['id'])
    card = deck(client, 'GET', card_path)
    assert outward['status'] == 'synced' and not outward['changed']
    assert card['title'] == task['name'] and card['duedate'].startswith('2027-01-12T12:30:00')
    assert [label['title'] for label in card['labels']] == ['Updated']
    assert [item['participant']['uid'] for item in card['assignedUsers']] == [viewer_name]
    passed('Relations-only edits update Deck title, deadline, labels and user assignments')

    deck(client, 'PUT', card_path, {'title': 'Finished in Deck', 'type': 'plain', 'owner': 'admin', 'description': 'Deck edited this task', 'order': 0,
        'duedate': '2027-01-20T10:00:00Z', 'startdate': '2027-01-10T09:00:00Z', 'done': '2026-12-07T10:00:00Z'})
    inward = adapter(client, 'sync', recordId=task['id'])
    task = inward['record']
    assert inward['changed'] and task['name'] == 'Finished in Deck' and task['status'] == 'completed'
    assert task['data']['dueAt'].startswith('2027-01-20T10:00:00') and task['data']['startAt'].startswith('2027-01-10T09:00:00')
    assert task['data']['relatedId'] == parent['id'] and task['ownerId'] == 'admin'
    passed('Deck-only changes return to Relations while local ownership and stakeholder links are retained')

    no_change = adapter(client, 'sync', recordId=task['id'])
    assert no_change['status'] == 'synced' and not no_change['changed']
    assert card_id == client.ok('GET', '/integrations/records/' + task['id'] + '/deck/exchange')['connection']['cardId']
    passed('Repeated synchronization is stable and creates no duplicate card or local update')

    task['name'] = 'Changed locally'; task = client.ok('PUT', '/records/' + task['id'], task)['record']
    current = deck(client, 'GET', card_path)
    deck(client, 'PUT', card_path, {'title': 'Changed remotely', 'type': 'plain', 'owner': 'admin', 'description': current['description'], 'order': 0, 'duedate': current['duedate'], 'startdate': current['startdate'], 'done': current['done']})
    conflict = adapter(client, 'sync', recordId=task['id'])
    assert conflict['status'] == 'conflict' and not conflict['changed']
    assert deck(client, 'GET', card_path)['title'] == 'Changed remotely'
    assert client.ok('GET', '/integrations/records/' + task['id'] + '/deck/exchange')['record']['name'] == 'Changed locally'
    resolved = adapter(client, 'apply', recordId=task['id'], direction='pull')
    assert resolved['record']['name'] == 'Changed remotely'
    passed('Simultaneous edits remain untouched until an explicit reviewed direction resolves the conflict')

    source = deck(client, 'POST', f'/boards/{board["id"]}/stacks/{stack["id"]}/cards', {'title': 'Import this fictional task', 'type': 'plain', 'order': 1, 'description': 'Imported context', 'duedate': '2027-02-01T10:00:00Z'})
    imported = adapter(client, 'import', boardId=board['id'], stackId=stack['id'], cardId=source['id'], options={'relatedId': parent['id']})
    repeated = adapter(client, 'import', boardId=board['id'], stackId=stack['id'], cardId=source['id'], options={'relatedId': parent['id']})
    assert imported['record']['id'] == repeated['record']['id'] and repeated['status'] == 'existing'
    assert imported['record']['visibility'] == 'restricted' and imported['record']['data']['relatedId'] == parent['id']
    passed('Deck import is idempotent and preserves the selected stakeholder and private initial access')

    moved_stack = deck(client, 'POST', f'/boards/{board["id"]}/stacks', {'title': 'In progress', 'order': 1})
    deck(client, 'PUT', f'/boards/{board["id"]}/stacks/{moved_stack["id"]}/cards/{card_id}/reorder', {'stackId': moved_stack['id'], 'order': 1})
    moved = adapter(client, 'sync', recordId=task['id'])
    assert moved['status'] == 'synced' and moved['connection']['stackId'] == moved_stack['id']
    assert not moved['changed']
    passed('Moving a Deck card between lists retains the same task and updates its stored list connection')

    recovery_task = client.ok('POST', '/records', {'kind': 'task', 'name': 'Lost response recovery', 'tags': ['Retry'], 'data': {'description': 'Original text'}}, statuses=(201,))['record']
    state = client.ok('GET', '/integrations/records/' + recovery_task['id'] + '/deck/exchange')
    half_created = deck(client, 'POST', f'/boards/{board["id"]}/stacks/{stack["id"]}/cards', {'title': recovery_task['name'], 'type': 'plain', 'order': 2,
        'description': 'Original text\n\n[Open the source record in Relations](' + state['sourceUrl'] + ')\n' + state['marker']})
    retry_label = deck(client, 'POST', f'/boards/{board["id"]}/labels', {'title': 'Retry', 'color': '0082c9'})
    half_path = f'/boards/{board["id"]}/stacks/{stack["id"]}/cards/{half_created["id"]}'
    deck(client, 'PUT', half_path + '/assignLabel', {'labelId': retry_label['id']})
    deck(client, 'PUT', half_path + '/assignUser', {'userId': viewer_name, 'type': 0})
    recovered = adapter(client, 'connect', recordId=recovery_task['id'], boardId=board['id'], stackId=stack['id'], options={'assignees': [viewer_name]})
    assert recovered['connection']['cardId'] == half_created['id']
    recovered_card = deck(client, 'GET', f'/boards/{board["id"]}/stacks/{stack["id"]}/cards/{half_created["id"]}')
    assert [label['title'] for label in recovered_card['labels']] == ['Retry']
    matching = [card for item in deck(client, 'GET', f'/boards/{board["id"]}/stacks') for card in item.get('cards', []) if state['marker'] in (card.get('description') or '')]
    assert len(matching) == 1
    passed('A lost creation response reuses the source marker and completes labels without duplicating cards')

    current = client.ok('GET', '/integrations/records/' + recovery_task['id'] + '/deck/exchange')
    connection = current['connection']
    frozen = client.ok('POST', '/integrations/records/' + recovery_task['id'] + '/deck/exchange/preview', {**{key: connection[key] for key in ('boardId', 'stackId', 'cardId')}, 'snapshot': current['local']})
    edited = current['record']; edited['name'] = 'Edited after preview'
    client.ok('PUT', '/records/' + edited['id'], edited)
    assert client.request('POST', '/integrations/records/' + edited['id'] + '/deck/exchange/commit', {'token': frozen['token'], 'action': 'pull', 'snapshot': current['local']})[0] == 409
    passed('A stale Deck preview cannot overwrite a newer Relations revision')

    linked = client.ok('GET', '/integrations/deck/links')['recordIds']
    assert task['id'] in linked and imported['record']['id'] in linked
    assert viewer.request('GET', '/integrations/records/' + imported['record']['id'] + '/deck/exchange')[0] == 404
    assert viewer.request('POST', '/integrations/records/' + task['id'] + '/deck/exchange/preview', {})[0] == 403
    assert client.request('POST', '/integrations/deck/import', {}, csrf=False)[0] in (403, 412)
    passed('Native integration routes preserve restricted-record access, viewer roles and CSRF enforcement')

    # Keep only the isolated Relations audit fixture; remove this test's board.
    deck(client, 'DELETE', f'/boards/{board["id"]}', expected=(200, 204))
    return {'version': app_version, 'passed': len(checks), 'checks': checks, 'actualJavaScriptAdapter': True, 'testBoardRemoved': True, 'privateReviewDataChanged': False}


def main():
    """Keep the disposable HTTP listener and session tests in one process context."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--server-root', type=Path, required=True)
    parser.add_argument('--php', required=True)
    parser.add_argument('--credentials', type=Path, required=True)
    parser.add_argument('--port', type=int, default=8768)
    parser.add_argument('--report', type=Path)
    args = parser.parse_args()
    with tempfile.TemporaryFile() as logs:
        server = subprocess.Popen([args.php, '-S', f'127.0.0.1:{args.port}', '-t', str(args.server_root)], stdout=logs, stderr=logs)
        try:
            for _ in range(50):
                try:
                    with socket.create_connection(('127.0.0.1', args.port), timeout=.2):
                        break
                except OSError:
                    if server.poll() is not None:
                        raise RuntimeError('Local PHP test server exited')
                    time.sleep(.1)
            result = run(f'http://127.0.0.1:{args.port}', json.loads(args.credentials.read_text()))
            if args.report:
                args.report.write_text(json.dumps(result, indent=2) + '\n')
            print(json.dumps(result, indent=2))
        finally:
            server.terminate(); server.wait(timeout=10)


if __name__ == '__main__':
    main()
