const SUPABASE_URL = 'https://suzmedivpzwgecbhgbks.supabase.co';
const SUPABASE_KEY = 'sb_publishable_EU98MMH1xKJ2CVgFaH8iag_qJPYPDXr';

let podPin = localStorage.getItem('pod_pin') || '';
let db = createDbClient(podPin);

function createDbClient(pin) {
	return supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
		global: { headers: { 'x-pod-pin': pin } }
	});
}

function ensurePodPin() {
	if (!podPin) {
		const entered = prompt('Enter the Pod Admin PIN for this action:');
		if (!entered) return false;
		podPin = entered.trim();
		localStorage.setItem('pod_pin', podPin);
		db = createDbClient(podPin);
	}
	return true;
}

function handleDbError(error, actionLabel) {
	if (error && error.message && (error.message.includes('row-level security') || error.message.includes('Invalid Pod PIN'))) {
		localStorage.removeItem('pod_pin');
		podPin = '';
		db = createDbClient('');
		alert('Incorrect Pod PIN. Please try again.');
	} else if (error) {
		alert(`Error ${actionLabel}: ${error.message}`);
	}
}

let allPlayers = [];
let allDecks = [];
let allStatsRows = [];

let activeFilters = { year: 'all', podSize: 'all' };
let selectedPlayerId = null;

let overallSort = { key: 'wins', dir: 'desc' };
let cmdSort = { key: 'wins', dir: 'desc' };
let showOverallSeats = false;
let showCmdSeats = false;

async function init() {
	document.getElementById('year').value = new Date().getFullYear();
	await fetchRoster();
	buildSeatInputs();
	refreshDashboard();
}

async function fetchRoster() {
	const { data: players } = await db.from('players').select('*').order('name');
	const { data: decks } = await db.from('decks').select('*').order('commander');
	allPlayers = players || [];
	allDecks = decks || [];
	renderManagementLists();
}

function refreshDashboard() {
	loadActiveGames();
	loadTables();
}

document.getElementById('toggle-manage-btn').addEventListener('click', () => {
	document.getElementById('manage-panel').classList.toggle('hidden');
});

function renderManagementLists() {
	const playersList = document.getElementById('manage-players-list');
	playersList.innerHTML = allPlayers.map(p => `
		<div class="manage-item">
			<span>${p.name}</span>
			<button type="button" class="sm-btn" onclick="renamePlayer('${p.id}', '${p.name.replace(/'/g, "\\'")}')">Rename</button>
		</div>
	`).join('');

	const deckSelect = document.getElementById('deck-player-select');
	const prevSelected = deckSelect.value;
	deckSelect.innerHTML = `<option value="">-- Select Player to Manage Decks --</option>` +
		allPlayers.map(p => `<option value="${p.id}" ${p.id === prevSelected ? 'selected' : ''}>${p.name}</option>`).join('');

	renderManageDecksForPlayer(deckSelect.value);
}

document.getElementById('deck-player-select').addEventListener('change', (e) => {
	renderManageDecksForPlayer(e.target.value);
});

function renderManageDecksForPlayer(playerId) {
	const decksList = document.getElementById('manage-decks-list');
	if (!playerId) {
		decksList.innerHTML = `<div style="color: #666; font-size: 13px; padding: 6px 0;">Select a player above to view, rename, or retire their commanders.</div>`;
		return;
	}

	const playerDecks = allDecks.filter(d => d.player_id === playerId);
	if (playerDecks.length === 0) {
		decksList.innerHTML = `<div style="color: #666; font-size: 13px; padding: 6px 0;">No commanders added yet for this player.</div>`;
		return;
	}

	decksList.innerHTML = playerDecks.map(d => `
		<div class="manage-item">
			<span class="${d.is_active ? '' : 'retired-text'}">${d.commander}</span>
			<div style="display: flex; gap: 4px;">
				<button type="button" class="sm-btn" onclick="renameCommander('${d.id}', '${d.commander.replace(/'/g, "\\'")}')">Rename</button>
				<button type="button" class="sm-btn" onclick="toggleDeckActive('${d.id}', ${!d.is_active})">
					${d.is_active ? 'Retire' : 'Reactivate'}
				</button>
			</div>
		</div>
	`).join('');
}

document.getElementById('add-player-form').addEventListener('submit', async (e) => {
	e.preventDefault();
	if (!ensurePodPin()) return;

	const nameInput = document.getElementById('new-player-name');
	const name = nameInput.value.trim();
	if (!name) return;

	const { error } = await db.from('players').insert([{ name }]);
	if (error) return handleDbError(error, 'adding player');

	nameInput.value = '';
	await fetchRoster();
	buildSeatInputs();
	refreshDashboard();
});

async function renamePlayer(playerId, oldName) {
	if (!ensurePodPin()) return;

	const newName = prompt('Enter new player name:', oldName);
	if (!newName || newName.trim() === '' || newName.trim() === oldName) return;

	const { error } = await db.from('players').update({ name: newName.trim() }).eq('id', playerId);
	if (error) return handleDbError(error, 'renaming player');

	await fetchRoster();
	buildSeatInputs();
	refreshDashboard();
}

document.getElementById('add-deck-form').addEventListener('submit', async (e) => {
	e.preventDefault();
	const playerId = document.getElementById('deck-player-select').value;
	if (!playerId) return alert('Please select a player first.');

	const commanderInput = document.getElementById('new-commander-name');
	const commander = commanderInput.value.trim();
	if (!commander) return;

	const { error } = await db.from('decks').insert([{ player_id: playerId, commander, is_active: true }]);
	if (error) return alert('Error adding commander: ' + error.message);

	commanderInput.value = '';
	await fetchRoster();
	buildSeatInputs();
	applyFiltersAndRender();
});

async function renameCommander(deckId, oldName) {
	const newName = prompt('Enter new commander name:', oldName);
	if (!newName || newName.trim() === '' || newName.trim() === oldName) return;

	const { error } = await db.from('decks').update({ commander: newName.trim() }).eq('id', deckId);
	if (error) return alert('Error renaming commander: ' + error.message);

	await fetchRoster();
	buildSeatInputs();
	refreshDashboard();
}

async function toggleDeckActive(deckId, newState) {
	const { error } = await db.from('decks').update({ is_active: newState }).eq('id', deckId);
	if (error) return alert('Error updating deck status: ' + error.message);

	await fetchRoster();
	buildSeatInputs();
	applyFiltersAndRender();
}

function buildSeatInputs() {
	const container = document.getElementById('seats-container');
	container.innerHTML = '';

	for (let seat = 1; seat <= 4; seat++) {
		const row = document.createElement('div');
		row.className = 'seat-row';
		row.innerHTML = `
			<strong>Seat ${seat}:</strong>
			<select class="player-select" data-seat="${seat}">
				<option value="">-- Empty Seat --</option>
				${allPlayers.map(p => `<option value="${p.id}">${p.name}</option>`).join('')}
			</select>
			<select class="deck-select" data-seat="${seat}" disabled>
				<option value="">-- Select Player First --</option>
			</select>
		`;
		container.appendChild(row);
	}

	document.querySelectorAll('.player-select').forEach(select => {
		select.addEventListener('change', (e) => {
			const seat = e.target.dataset.seat;
			const playerId = e.target.value;
			const deckSelect = document.querySelector(`.deck-select[data-seat="${seat}"]`);

			const playerDecks = allDecks.filter(d => d.player_id === playerId && d.is_active);
			deckSelect.innerHTML = `<option value="">-- Choose Commander --</option>` +
				playerDecks.map(d => `<option value="${d.id}">${d.commander}</option>`).join('');
			deckSelect.disabled = !playerId;
		});
	});
}

document.getElementById('start-game-form').addEventListener('submit', async (e) => {
	e.preventDefault();
	const year = parseInt(document.getElementById('year').value);
	const seatsToInsert = [];
	const selectedPlayerIds = new Set();

	for (let seat = 1; seat <= 4; seat++) {
		const playerId = document.querySelector(`.player-select[data-seat="${seat}"]`).value;
		const deckId = document.querySelector(`.deck-select[data-seat="${seat}"]`).value;

		if (playerId && !deckId) return alert(`Please select a commander for Seat ${seat}.`);
		if (playerId && deckId) {
			if (selectedPlayerIds.has(playerId)) {
				const dupName = allPlayers.find(p => p.id === playerId)?.name || 'A player';
				return alert(`${dupName} is selected in more than one seat. Each seat must be a different player.`);
			}
			selectedPlayerIds.add(playerId);
			seatsToInsert.push({ player_id: playerId, deck_id: deckId, seat_order: seat, is_winner: false });
		}
	}

	if (seatsToInsert.length < 3) return alert('Select at least 3 players and commanders.');

	const { data: game, error: gameErr } = await db
		.from('games')
		.insert([{ year, status: 'in_progress' }])
		.select()
		.single();

	if (gameErr) return alert('Error starting game: ' + gameErr.message);

	const rows = seatsToInsert.map(s => ({ ...s, game_id: game.id }));
	const { error: seatErr } = await db.from('game_seats').insert(rows);
	if (seatErr) return alert('Error saving seats: ' + seatErr.message);

	e.target.reset();
	document.getElementById('year').value = new Date().getFullYear();
	buildSeatInputs();
	refreshDashboard();
});

async function loadActiveGames() {
	const { data: activeGames } = await db
		.from('games')
		.select(`id, game_number, year, game_seats ( id, seat_order, players(name), decks(commander) )`)
		.eq('status', 'in_progress')
		.order('created_at', { ascending: false });

	const container = document.getElementById('active-games-container');
	if (!activeGames || activeGames.length === 0) {
		container.innerHTML = '';
		return;
	}

	container.innerHTML = activeGames.map(game => {
		const sortedSeats = game.game_seats.sort((a, b) => a.seat_order - b.seat_order);
		return `
			<div class="card active-game">
				<h3 style="margin-top: 0;">Game #${game.game_number} In Progress (${game.year})</h3>
				${sortedSeats.map(s => `
					<div class="seat-row">
						<span><strong>Seat ${s.seat_order}:</strong> ${s.players.name} (${s.decks.commander})</span>
						<button class="primary" onclick="recordWinner('${game.id}', '${s.id}')">🏆 ${s.players.name} Won</button>
					</div>
				`).join('')}
				<button onclick="cancelGame('${game.id}')" class="danger" style="margin-top: 10px;">Cancel / Delete Game</button>
			</div>
		`;
	}).join('');
}

async function recordWinner(gameId, winningSeatId) {
	const { error: seatErr } = await db.from('game_seats').update({ is_winner: true }).eq('id', winningSeatId);
	if (seatErr) return alert('Error updating winner: ' + seatErr.message);

	const { error: gameErr } = await db.from('games').update({ status: 'completed' }).eq('id', gameId);
	if (gameErr) return alert('Error completing game: ' + gameErr.message);

	refreshDashboard();
}

async function cancelGame(gameId) {
	if (!ensurePodPin()) return;
	if (!confirm('Delete this unfinished game?')) return;

	const { data, error } = await db.from('games').delete().eq('id', gameId).select();
	if (error) return handleDbError(error, 'canceling game');
	if (!data || data.length === 0) {
		return handleDbError({ message: 'Invalid Pod PIN' }, 'canceling game');
	}

	await db.rpc('reset_game_number_seq');
	refreshDashboard();
}
function formatPct(wins, games) {
	return games > 0 ? ((wins / games) * 100).toFixed(1) + '%' : '-';
}

function sortStatsArray(arr, sortState) {
	return arr.sort((a, b) => {
		let valA, valB;
		const k = sortState.key;

		if (k === 'name') {
			valA = a.name.toLowerCase();
			valB = b.name.toLowerCase();
			return sortState.dir === 'asc' ? valA.localeCompare(valB) : valB.localeCompare(valA);
		} else if (k === 'games') {
			valA = a.games; valB = b.games;
		} else if (k === 'wins') {
			valA = a.wins; valB = b.wins;
		} else if (k === 'winRate') {
			valA = a.games > 0 ? a.wins / a.games : -1;
			valB = b.games > 0 ? b.wins / b.games : -1;
		} else if (k.startsWith('s')) {
			const seatNum = parseInt(k[1]);
			const metric = k.slice(3);
			const sA = a.seats[seatNum];
			const sB = b.seats[seatNum];
			if (metric === 'games') { valA = sA.games; valB = sB.games; }
			else if (metric === 'wins') { valA = sA.wins; valB = sB.wins; }
			else if (metric === 'winRate') {
				valA = sA.games > 0 ? sA.wins / sA.games : -1;
				valB = sB.games > 0 ? sB.wins / sB.games : -1;
			}
		}

		if (valA === valB) return b.games - a.games;
		return sortState.dir === 'asc' ? valA - valB : valB - valA;
	});
}

async function loadTables() {
	const { data: rows } = await db.from('game_stats_view').select('*').range(0, 9999);
	allStatsRows = rows || [];

	buildYearDropdown();
	applyFiltersAndRender();
}

function buildYearDropdown() {
	const select = document.getElementById('year-select');
	const years = [...new Set(allStatsRows.map(r => r.year))].sort((a, b) => b - a);

	if (activeFilters.year !== 'all' && !years.includes(activeFilters.year)) {
		activeFilters.year = 'all';
	}

	select.innerHTML = `<option value="all">All Time</option>` +
		years.map(y => `<option value="${y}" ${activeFilters.year === y ? 'selected' : ''}>${y}</option>`).join('');
}

document.getElementById('year-select').addEventListener('change', (e) => {
	activeFilters.year = e.target.value === 'all' ? 'all' : parseInt(e.target.value);
	applyFiltersAndRender();
});

document.querySelectorAll('[data-pod]').forEach(btn => {
	btn.addEventListener('click', () => {
		activeFilters.podSize = btn.dataset.pod === 'all' ? 'all' : parseInt(btn.dataset.pod);
		document.querySelectorAll('[data-pod]').forEach(b => b.classList.remove('active'));
		btn.classList.add('active');
		applyFiltersAndRender();
	});
});

document.getElementById('toggle-overall-seats').addEventListener('click', (e) => {
	showOverallSeats = !showOverallSeats;
	document.getElementById('overall-table-wrap').classList.toggle('hide-seats', !showOverallSeats);
	e.target.textContent = showOverallSeats ? '− Hide Seat 1–4 Breakdown' : '+ Show Seat 1–4 Breakdown';
});

document.querySelectorAll('#overall-table th.sortable').forEach(th => {
	th.addEventListener('click', () => {
		const key = th.dataset.sort;
		overallSort = overallSort.key === key
			? { key, dir: overallSort.dir === 'desc' ? 'asc' : 'desc' }
			: { key, dir: key === 'name' ? 'asc' : 'desc' };
		applyFiltersAndRender();
	});
});

function applyFiltersAndRender() {
	const filteredRows = allStatsRows.filter(r => {
		const matchesYear = activeFilters.year === 'all' || r.year === activeFilters.year;
		const matchesPod = activeFilters.podSize === 'all' || r.pod_size === activeFilters.podSize;
		return matchesYear && matchesPod;
	});

	renderOverallTable(filteredRows);
	renderPlayerDeepDive(filteredRows);
	renderGamesTable(filteredRows);
}

function renderOverallTable(rows) {
	document.querySelectorAll('#overall-table th.sortable').forEach(th => {
		const baseText = th.textContent.replace(/ [▲▼]$/, '');
		th.textContent = th.dataset.sort === overallSort.key
			? `${baseText} ${overallSort.dir === 'asc' ? '▲' : '▼'}`
			: baseText;
	});

	const playerStats = {};
	const seatTotals = { 1: { games: 0, wins: 0 }, 2: { games: 0, wins: 0 }, 3: { games: 0, wins: 0 }, 4: { games: 0, wins: 0 } };
	let totalWins = 0;

	rows.forEach(r => {
		if (!playerStats[r.player_name]) {
			playerStats[r.player_name] = {
				name: r.player_name, games: 0, wins: 0,
				seats: { 1: { games: 0, wins: 0 }, 2: { games: 0, wins: 0 }, 3: { games: 0, wins: 0 }, 4: { games: 0, wins: 0 } }
			};
		}

		const p = playerStats[r.player_name];
		p.games++;
		seatTotals[r.seat_order].games++;
		p.seats[r.seat_order].games++;

		if (r.is_winner) {
			p.wins++;
			totalWins++;
			seatTotals[r.seat_order].wins++;
			p.seats[r.seat_order].wins++;
		}
	});

	const totalGames = new Set(rows.map(r => r.game_id)).size;
	const tbody = document.querySelector('#overall-table tbody');

	if (totalGames === 0) {
		tbody.innerHTML = `<tr><td colspan="16">No completed games match this filter combination.</td></tr>`;
		document.querySelector('#overall-table tfoot').innerHTML = '';
		return;
	}

	const sortedPlayers = sortStatsArray(Object.values(playerStats), overallSort);

	tbody.innerHTML = sortedPlayers.map(p => `
		<tr>
			<td><strong>${p.name}</strong></td>
			<td class="overall-col">${p.games}</td>
			<td class="overall-col">${p.wins}</td>
			<td class="overall-col overall-end">${formatPct(p.wins, p.games)}</td>
			<td class="seat-col">${p.seats[1].games}</td>
			<td class="seat-col">${p.seats[1].wins}</td>
			<td class="seat-col">${formatPct(p.seats[1].wins, p.seats[1].games)}</td>
			<td class="seat-col">${p.seats[2].games}</td>
			<td class="seat-col">${p.seats[2].wins}</td>
			<td class="seat-col">${formatPct(p.seats[2].wins, p.seats[2].games)}</td>
			<td class="seat-col">${p.seats[3].games}</td>
			<td class="seat-col">${p.seats[3].wins}</td>
			<td class="seat-col">${formatPct(p.seats[3].wins, p.seats[3].games)}</td>
			<td class="seat-col">${p.seats[4].games}</td>
			<td class="seat-col">${p.seats[4].wins}</td>
			<td class="seat-col">${formatPct(p.seats[4].wins, p.seats[4].games)}</td>
		</tr>
	`).join('');

	document.querySelector('#overall-table tfoot').innerHTML = `
		<tr>
			<td>Total / Seat Avg</td>
			<td class="overall-col">${totalGames}</td>
			<td class="overall-col">${totalWins}</td>
			<td class="overall-col overall-end">-</td>
			<td class="seat-col">${seatTotals[1].games}</td>
			<td class="seat-col">${seatTotals[1].wins}</td>
			<td class="seat-col">${formatPct(seatTotals[1].wins, seatTotals[1].games)}</td>
			<td class="seat-col">${seatTotals[2].games}</td>
			<td class="seat-col">${seatTotals[2].wins}</td>
			<td class="seat-col">${formatPct(seatTotals[2].wins, seatTotals[2].games)}</td>
			<td class="seat-col">${seatTotals[3].games}</td>
			<td class="seat-col">${seatTotals[3].wins}</td>
			<td class="seat-col">${formatPct(seatTotals[3].wins, seatTotals[3].games)}</td>
			<td class="seat-col">${seatTotals[4].games}</td>
			<td class="seat-col">${seatTotals[4].wins}</td>
			<td class="seat-col">${formatPct(seatTotals[4].wins, seatTotals[4].games)}</td>
		</tr>
	`;
}
function renderPlayerDeepDive(rows) {
	const select = document.getElementById('player-deep-select');
	const detailContainer = document.getElementById('player-deep-dive-container');

	if (!rows || rows.length === 0) {
		select.innerHTML = `<option value="">No players</option>`;
		detailContainer.innerHTML = `<p>No player data matches this filter combination.</p>`;
		return;
	}

	const playerMap = {};
	rows.forEach(r => {
		if (!playerMap[r.player_id]) playerMap[r.player_id] = { id: r.player_id, name: r.player_name };
	});

	const availablePlayers = Object.values(playerMap).sort((a, b) => a.name.localeCompare(b.name));
	if (!selectedPlayerId || !playerMap[selectedPlayerId]) selectedPlayerId = availablePlayers[0].id;

	select.innerHTML = availablePlayers.map(p => `
		<option value="${p.id}" ${p.id === selectedPlayerId ? 'selected' : ''}>${p.name}</option>
	`).join('');

	select.onchange = (e) => {
		selectedPlayerId = e.target.value;
		renderPlayerDeepDive(rows);
	};

	const pRows = rows.filter(r => r.player_id === selectedPlayerId);
	const playerName = playerMap[selectedPlayerId].name;

	let totalGames = 0;
	let totalWins = 0;
	const commanders = {};
	const pods = { 3: { games: 0, wins: 0 }, 4: { games: 0, wins: 0 } };
	const seats = { 1: { games: 0, wins: 0 }, 2: { games: 0, wins: 0 }, 3: { games: 0, wins: 0 }, 4: { games: 0, wins: 0 } };
	const years = {};

	allDecks.filter(d => d.player_id === selectedPlayerId).forEach(d => {
		commanders[d.id] = {
			deckId: d.id, name: d.commander, isActive: d.is_active,
			games: 0, wins: 0, earliestGame: Infinity,
			seats: { 1: { games: 0, wins: 0 }, 2: { games: 0, wins: 0 }, 3: { games: 0, wins: 0 }, 4: { games: 0, wins: 0 } }
		};
	});

	pRows.forEach(r => {
		totalGames++;
		if (r.is_winner) totalWins++;

		const cmd = commanders[r.deck_id];
		if (cmd) {
			cmd.games++;
			cmd.seats[r.seat_order].games++;
			if (r.is_winner) {
				cmd.wins++;
				cmd.seats[r.seat_order].wins++;
			}
			if (r.game_number < cmd.earliestGame) cmd.earliestGame = r.game_number;
		}

		if (pods[r.pod_size]) {
			pods[r.pod_size].games++;
			if (r.is_winner) pods[r.pod_size].wins++;
		}
		if (seats[r.seat_order]) {
			seats[r.seat_order].games++;
			if (r.is_winner) seats[r.seat_order].wins++;
		}
		if (!years[r.year]) years[r.year] = { games: 0, wins: 0 };
		years[r.year].games++;
		if (r.is_winner) years[r.year].wins++;
	});

	const minGamesRequired = totalGames * 0.08;
	const topCmd = Object.values(commanders)
		.filter(c => c.games > 0 && c.games >= minGamesRequired)
		.sort((a, b) => (b.wins / b.games) - (a.wins / a.games) || a.earliestGame - b.earliestGame)[0];

	const topCmdDisplay = topCmd ? `${topCmd.name} (${formatPct(topCmd.wins, topCmd.games)})` : 'N/A (< 8% threshold)';

	const favSeat = Object.entries(seats)
		.filter(([, s]) => s.games > 0)
		.sort((a, b) => (b[1].wins / b[1].games) - (a[1].wins / a[1].games) || parseInt(a[0]) - parseInt(b[0]))[0];

	const favSeatDisplay = favSeat ? `Seat ${favSeat[0]} (${formatPct(favSeat[1].wins, favSeat[1].games)})` : '-';

	const allTimeLatestByDeck = {};
	allStatsRows.filter(r => r.player_id === selectedPlayerId).forEach(r => {
		if (!allTimeLatestByDeck[r.deck_id] || r.game_number > allTimeLatestByDeck[r.deck_id]) {
			allTimeLatestByDeck[r.deck_id] = r.game_number;
		}
	});
	const globalMaxGame = allStatsRows.reduce((max, r) => Math.max(max, r.game_number), 0);

	const dustyDecks = allDecks
		.filter(d => d.player_id === selectedPlayerId && d.is_active)
		.map(d => ({ name: d.commander, lastGame: allTimeLatestByDeck[d.id] || 0 }))
		.sort((a, b) => a.lastGame - b.lastGame)
		.slice(0, 5);

	const dustyRowsHtml = dustyDecks.length > 0
		? dustyDecks.map(d => {
			const lastPlayedText = d.lastGame === 0 ? 'Never played' : `Game #${d.lastGame}`;
			const agoText = d.lastGame === 0 ? '-' : `${globalMaxGame - d.lastGame}`;
			return `<tr><td><strong>${d.name}</strong></td><td>${lastPlayedText}</td><td>${agoText}</td></tr>`;
		}).join('')
		: `<tr><td colspan="3">No active decks</td></tr>`;

	const visibleCommanders = Object.values(commanders).filter(c => c.games > 0 || c.isActive);
	const sortedCommanders = sortStatsArray(visibleCommanders, cmdSort);
	const sortIcon = (key) => cmdSort.key === key ? (cmdSort.dir === 'asc' ? ' ▲' : ' ▼') : '';

	const cmdDeepRowsHtml = sortedCommanders.map(c => `
		<tr style="${c.isActive ? '' : 'opacity: 0.6;'}">
			<td><strong>${c.name}</strong> ${c.isActive ? '' : '<small>(Retired)</small>'}</td>
			<td class="overall-col">${c.games}</td>
			<td class="overall-col">${c.wins}</td>
			<td class="overall-col overall-end">${formatPct(c.wins, c.games)}</td>
			<td class="seat-col">${c.seats[1].games}</td>
			<td class="seat-col">${c.seats[1].wins}</td>
			<td class="seat-col">${formatPct(c.seats[1].wins, c.seats[1].games)}</td>
			<td class="seat-col">${c.seats[2].games}</td>
			<td class="seat-col">${c.seats[2].wins}</td>
			<td class="seat-col">${formatPct(c.seats[2].wins, c.seats[2].games)}</td>
			<td class="seat-col">${c.seats[3].games}</td>
			<td class="seat-col">${c.seats[3].wins}</td>
			<td class="seat-col">${formatPct(c.seats[3].wins, c.seats[3].games)}</td>
			<td class="seat-col">${c.seats[4].games}</td>
			<td class="seat-col">${c.seats[4].wins}</td>
			<td class="seat-col">${formatPct(c.seats[4].wins, c.seats[4].games)}</td>
		</tr>
	`).join('');

	detailContainer.innerHTML = `
		<div class="quick-stats">
			<div class="stat-box"><div class="stat-label">Games Played</div><div class="stat-val">${totalGames}</div></div>
			<div class="stat-box"><div class="stat-label">Win Rate</div><div class="stat-val">${formatPct(totalWins, totalGames)} (${totalWins}W)</div></div>
			<div class="stat-box"><div class="stat-label">Top Commander</div><div class="stat-val">${topCmdDisplay}</div></div>
			<div class="stat-box"><div class="stat-label">Favourite Seat</div><div class="stat-val">${favSeatDisplay}</div></div>
		</div>

		<div class="theme-cmd">
			<div class="table-header-row">
				<div class="card-section-title" style="margin: 0;">${playerName}'s Commanders</div>
				<button type="button" id="toggle-cmd-seats" class="sm-btn">
					${showCmdSeats ? '− Hide Seat 1–4 Breakdown' : '+ Show Seat 1–4 Breakdown'}
				</button>
			</div>
			<div class="table-wrap ${showCmdSeats ? '' : 'hide-seats'}">
				<table id="cmd-deep-table">
					<thead>
						<tr>
							<th rowspan="2" class="sortable" data-cmd-sort="name">Commander${sortIcon('name')}</th>
							<th colspan="3" class="overall-col overall-end">Overall</th>
							<th colspan="3" class="seat-col">Seat 1</th>
							<th colspan="3" class="seat-col">Seat 2</th>
							<th colspan="3" class="seat-col">Seat 3</th>
							<th colspan="3" class="seat-col">Seat 4</th>
						</tr>
						<tr>
							<th class="sortable overall-col" data-cmd-sort="games">Games${sortIcon('games')}</th>
							<th class="sortable overall-col" data-cmd-sort="wins">Wins${sortIcon('wins')}</th>
							<th class="sortable overall-col overall-end" data-cmd-sort="winRate">Win %${sortIcon('winRate')}</th>
							<th class="sortable seat-col" data-cmd-sort="s1_games">Games${sortIcon('s1_games')}</th>
							<th class="sortable seat-col" data-cmd-sort="s1_wins">Wins${sortIcon('s1_wins')}</th>
							<th class="sortable seat-col" data-cmd-sort="s1_winRate">Win %${sortIcon('s1_winRate')}</th>
							<th class="sortable seat-col" data-cmd-sort="s2_games">Games${sortIcon('s2_games')}</th>
							<th class="sortable seat-col" data-cmd-sort="s2_wins">Wins${sortIcon('s2_wins')}</th>
							<th class="sortable seat-col" data-cmd-sort="s2_winRate">Win %${sortIcon('s2_winRate')}</th>
							<th class="sortable seat-col" data-cmd-sort="s3_games">Games${sortIcon('s3_games')}</th>
							<th class="sortable seat-col" data-cmd-sort="s3_wins">Wins${sortIcon('s3_wins')}</th>
							<th class="sortable seat-col" data-cmd-sort="s3_winRate">Win %${sortIcon('s3_winRate')}</th>
							<th class="sortable seat-col" data-cmd-sort="s4_games">Games${sortIcon('s4_games')}</th>
							<th class="sortable seat-col" data-cmd-sort="s4_wins">Wins${sortIcon('s4_wins')}</th>
							<th class="sortable seat-col" data-cmd-sort="s4_winRate">Win %${sortIcon('s4_winRate')}</th>
						</tr>
					</thead>
					<tbody>${cmdDeepRowsHtml}</tbody>
					<tfoot>
						<tr>
							<td>${playerName} Total</td>
							<td class="overall-col">${totalGames}</td>
							<td class="overall-col">${totalWins}</td>
							<td class="overall-col overall-end">${formatPct(totalWins, totalGames)}</td>
							<td class="seat-col">${seats[1].games}</td>
							<td class="seat-col">${seats[1].wins}</td>
							<td class="seat-col">${formatPct(seats[1].wins, seats[1].games)}</td>
							<td class="seat-col">${seats[2].games}</td>
							<td class="seat-col">${seats[2].wins}</td>
							<td class="seat-col">${formatPct(seats[2].wins, seats[2].games)}</td>
							<td class="seat-col">${seats[3].games}</td>
							<td class="seat-col">${seats[3].wins}</td>
							<td class="seat-col">${formatPct(seats[3].wins, seats[3].games)}</td>
							<td class="seat-col">${seats[4].games}</td>
							<td class="seat-col">${seats[4].wins}</td>
							<td class="seat-col">${formatPct(seats[4].wins, seats[4].games)}</td>
						</tr>
					</tfoot>
				</table>
			</div>
		</div>

		<div class="sub-grid">
			<div class="theme-pod">
				<div class="card-section-title">By Pod Size</div>
				<table>
					<thead><tr><th>Pod</th><th>Games</th><th>Wins</th><th>Win %</th></tr></thead>
					<tbody>${[3, 4].map(sz => `<tr><td>${sz}-Pod</td><td>${pods[sz].games}</td><td>${pods[sz].wins}</td><td>${formatPct(pods[sz].wins, pods[sz].games)}</td></tr>`).join('')}</tbody>
				</table>
			</div>
			<div class="theme-seat">
				<div class="card-section-title">By Seat</div>
				<table>
					<thead><tr><th>Seat</th><th>Games</th><th>Wins</th><th>Win %</th></tr></thead>
					<tbody>${[1, 2, 3, 4].map(st => `<tr><td>Seat ${st}</td><td>${seats[st].games}</td><td>${seats[st].wins}</td><td>${formatPct(seats[st].wins, seats[st].games)}</td></tr>`).join('')}</tbody>
				</table>
			</div>
			<div class="theme-year">
				<div class="card-section-title">By Year</div>
				<table>
					<thead><tr><th>Year</th><th>Games</th><th>Wins</th><th>Win %</th></tr></thead>
					<tbody>${Object.entries(years).sort((a, b) => parseInt(b[0]) - parseInt(a[0])).map(([yr, ys]) => `<tr><td>${yr}</td><td>${ys.games}</td><td>${ys.wins}</td><td>${formatPct(ys.wins, ys.games)}</td></tr>`).join('')}</tbody>
				</table>
			</div>
			<div class="theme-dusty">
				<div class="card-section-title">Longest Unplayed (Active)</div>
				<div class="table-wrap">
					<table>
						<thead><tr><th>Commander</th><th>Last Played</th><th>Games Ago</th></tr></thead>
						<tbody>${dustyRowsHtml}</tbody>
					</table>
				</div>
			</div>
		</div>
	`;

	document.getElementById('toggle-cmd-seats').addEventListener('click', () => {
		showCmdSeats = !showCmdSeats;
		renderPlayerDeepDive(rows);
	});

	document.querySelectorAll('#cmd-deep-table th.sortable').forEach(th => {
		th.addEventListener('click', () => {
			const key = th.dataset.cmdSort;
			cmdSort = cmdSort.key === key ? { key, dir: cmdSort.dir === 'desc' ? 'asc' : 'desc' } : { key, dir: key === 'name' ? 'asc' : 'desc' };
			renderPlayerDeepDive(rows);
		});
	});
}

function renderGamesTable(rows) {
	const gamesMap = {};
	const globalMaxGameNum = allStatsRows.reduce((max, r) => Math.max(max, r.game_number), 0);

	rows.forEach(r => {
		if (!gamesMap[r.game_id]) {
			gamesMap[r.game_id] = { game_id: r.game_id, game_number: r.game_number, year: r.year, seats: {}, winner: '-' };
		}
		gamesMap[r.game_id].seats[r.seat_order] = `${r.player_name} (${r.commander})`;
		if (r.is_winner) gamesMap[r.game_id].winner = `${r.player_name} (${r.commander})`;
	});

	const tbody = document.querySelector('#games-table tbody');
	const gamesList = Object.values(gamesMap);

	if (gamesList.length === 0) {
		tbody.innerHTML = `<tr><td colspan="8">No completed games match this filter combination.</td></tr>`;
		return;
	}

	tbody.innerHTML = gamesList
		.sort((a, b) => b.game_number - a.game_number)
		.map(g => {
			const isLatest = g.game_number === globalMaxGameNum;
			return `
				<tr>
					<td>#${g.game_number}</td>
					<td>${g.year}</td>
					<td>${g.seats[1] || '-'}</td>
					<td>${g.seats[2] || '-'}</td>
					<td>${g.seats[3] || '-'}</td>
					<td>${g.seats[4] || '-'}</td>
					<td class="winner-cell">${g.winner}</td>
					<td>
						<button type="button" class="sm-btn" onclick="openEditGameModal('${g.game_id}')">Edit</button>
						${isLatest ? `<button type="button" class="sm-btn danger" onclick="deleteLatestGame('${g.game_id}', ${g.game_number})">Delete</button>` : ''}
					</td>
				</tr>
			`;
		}).join('');
}

async function deleteLatestGame(gameId, gameNum) {
	if (!ensurePodPin()) return;
	if (!confirm(`Delete Game #${gameNum}? This cannot be undone.`)) return;

	const { data, error } = await db.from('games').delete().eq('id', gameId).select();
	if (error) return handleDbError(error, 'deleting game');
	if (!data || data.length === 0) {
		return handleDbError({ message: 'Invalid Pod PIN' }, 'deleting game');
	}

	await db.rpc('reset_game_number_seq');
	refreshDashboard();
}

function openEditGameModal(gameId) {
	if (!ensurePodPin()) return;

	const gameRows = allStatsRows.filter(r => r.game_id === gameId);
	if (gameRows.length === 0) return;

	document.getElementById('edit-modal-title').textContent = `Edit Game #${gameRows[0].game_number}`;
	document.getElementById('edit-game-id').value = gameId;
	document.getElementById('edit-game-year').value = gameRows[0].year;

	const container = document.getElementById('edit-seats-container');
	container.innerHTML = '';

	for (let seat = 1; seat <= 4; seat++) {
		const existing = gameRows.find(r => r.seat_order === seat);
		const selPlayerId = existing ? existing.player_id : '';
		const selDeckId = existing ? existing.deck_id : '';
		const isWin = existing ? existing.is_winner : false;
		const playerDecks = allDecks.filter(d => d.player_id === selPlayerId);

		const row = document.createElement('div');
		row.className = 'seat-row';
		row.innerHTML = `
			<strong>Seat ${seat}:</strong>
			<select class="edit-player-select" data-seat="${seat}">
				<option value="">-- Empty Seat --</option>
				${allPlayers.map(p => `<option value="${p.id}" ${p.id === selPlayerId ? 'selected' : ''}>${p.name}</option>`).join('')}
			</select>
			<select class="edit-deck-select" data-seat="${seat}" ${selPlayerId ? '' : 'disabled'}>
				<option value="">-- Choose Commander --</option>
				${playerDecks.map(d => `<option value="${d.id}" ${d.id === selDeckId ? 'selected' : ''}>${d.commander}</option>`).join('')}
			</select>
			<label><input type="radio" name="edit-winner" value="${seat}" ${isWin ? 'checked' : ''}> Winner</label>
		`;
		container.appendChild(row);
	}

	container.querySelectorAll('.edit-player-select').forEach(sel => {
		sel.addEventListener('change', (e) => {
			const seat = e.target.dataset.seat;
			const pid = e.target.value;
			const dSel = container.querySelector(`.edit-deck-select[data-seat="${seat}"]`);
			const pDecks = allDecks.filter(d => d.player_id === pid);
			dSel.innerHTML = `<option value="">-- Choose Commander --</option>` +
				pDecks.map(d => `<option value="${d.id}">${d.commander}</option>`).join('');
			dSel.disabled = !pid;
		});
	});

	document.getElementById('edit-game-modal').classList.remove('hidden');
}

document.getElementById('close-edit-modal').addEventListener('click', () => {
	document.getElementById('edit-game-modal').classList.add('hidden');
});

document.getElementById('edit-game-form').addEventListener('submit', async (e) => {
	e.preventDefault();
	if (!ensurePodPin()) return;

	const gameId = document.getElementById('edit-game-id').value;
	const year = parseInt(document.getElementById('edit-game-year').value);
	const winnerRadio = document.querySelector('input[name="edit-winner"]:checked');
	if (!winnerRadio) return alert('Please select a winning seat.');
	const winningSeat = parseInt(winnerRadio.value);

	const newSeats = [];
	const seenPlayers = new Set();

	for (let seat = 1; seat <= 4; seat++) {
		const pid = document.querySelector(`.edit-player-select[data-seat="${seat}"]`).value;
		const did = document.querySelector(`.edit-deck-select[data-seat="${seat}"]`).value;
		if (pid && !did) return alert(`Please choose a commander for Seat ${seat}.`);
		if (pid && did) {
			if (seenPlayers.has(pid)) return alert('Each seat must be a different player.');
			seenPlayers.add(pid);
			newSeats.push({
				game_id: gameId,
				player_id: pid,
				deck_id: did,
				seat_order: seat,
				is_winner: seat === winningSeat
			});
		}
	}

	if (newSeats.length < 3) return alert('A game must have at least 3 players.');
	if (!newSeats.some(s => s.is_winner)) return alert('The selected winner must be in an occupied seat.');

	const { error: gErr } = await db.from('games').update({ year }).eq('id', gameId);
	if (gErr) return handleDbError(gErr, 'updating game');

	const { data: delData, error: delErr } = await db.from('game_seats').delete().eq('game_id', gameId).select();
	if (delErr) return handleDbError(delErr, 'updating seats');
	if (!delData || delData.length === 0) {
		return handleDbError({ message: 'Invalid Pod PIN' }, 'updating seats');
	}

	const { error: insErr } = await db.from('game_seats').insert(newSeats);
	if (insErr) return handleDbError(insErr, 'saving updated seats');

	document.getElementById('edit-game-modal').classList.add('hidden');
	refreshDashboard();
});

init();