const API_URL = 'api.php';
let transactions = [];
let hotelRooms = [];
let currentUser = null;

async function apiCall(action, data = {}) {
    try {
        const res = await fetch(`${API_URL}?action=${action}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data)
        });
        return await res.json();
    } catch (e) {
        console.error(e);
        return { success: false, error: 'Error de red' };
    }
}

document.addEventListener('DOMContentLoaded', async () => {
    updateDateDisplay();
    
    // Auth Check
    const storedUser = localStorage.getItem('hotel_user');
    const storedRole = localStorage.getItem('hotel_role');
    
    if (storedUser) {
        currentUser = { username: storedUser, role: storedRole };
        showMainApp();
    } else {
        // Inicializar BD y tablas si no existen
        await apiCall('init');
    }

    // Tab Switching
    document.querySelectorAll('.nav-item').forEach(item => {
        item.addEventListener('click', (e) => {
            e.preventDefault();
            switchTab(item.getAttribute('data-tab'));
        });
    });

    // Theme Toggle
    const themeBtn = document.getElementById('themeToggle');
    if (themeBtn) {
        themeBtn.addEventListener('click', () => {
            document.body.classList.toggle('dark-theme');
            document.body.classList.toggle('light-theme');
            const isDark = document.body.classList.contains('dark-theme');
            themeBtn.innerHTML = isDark ? '<i class="fa-solid fa-sun"></i>' : '<i class="fa-solid fa-moon"></i>';
        });
    }

    // C/F Toggle
    const cfToggle = document.getElementById('isCf');
    const nitInput = document.getElementById('nit');
    if (cfToggle && nitInput) {
        cfToggle.addEventListener('change', (e) => {
            if (e.target.checked) {
                nitInput.value = 'CF';
                nitInput.disabled = true;
            } else {
                nitInput.value = '';
                nitInput.disabled = false;
                nitInput.focus();
            }
        });
    }

    // Initial checkin dates setup
    setCheckinDates();

    // Setup Modals
    document.querySelectorAll('input[name="operacion"]').forEach(radio => {
        radio.addEventListener('change', populateRoomSelect);
    });

    // History Filters
    const filterBtns = document.querySelectorAll('.filter-btn');
    filterBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            filterBtns.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            renderHistory(btn.getAttribute('data-filter'));
        });
    });
    
    // Checkin Submit
    const checkinForm = document.getElementById('checkinForm');
    if (checkinForm) {
        checkinForm.addEventListener('submit', async (e) => {
            e.preventDefault();

            const fEntrada = document.getElementById('fechaEntrada').value;
            const fSalida = document.getElementById('fechaSalida').value;
            const hab = document.getElementById('habitacion').value;

            if (fEntrada >= fSalida) {
                alert("La fecha de salida debe ser posterior a la fecha de entrada.");
                return;
            }

            const hasConflict = transactions.some(tx => {
                if (tx.type === 'income' && (tx.status === 'active' || tx.status === 'reservation') && tx.habitacion === hab) {
                    return (fEntrada < tx.fechaSalida && fSalida > tx.fechaEntrada);
                }
                return false;
            });

            if (hasConflict) {
                alert(`La habitación ${hab} ya está reservada o en uso para estas fechas.`);
                return;
            }

            const isCf = document.getElementById('isCf').checked;
            const nitValue = isCf ? 'CF' : document.getElementById('nit').value;

            const incomes = transactions.filter(t => t.type === 'income');
            let nextReceiptNum = 1;
            if (incomes.length > 0) {
                const maxReceipt = Math.max(...incomes.map(t => parseInt(t.recibo, 10) || 0));
                nextReceiptNum = maxReceipt + 1;
            }
            const formattedReceipt = String(nextReceiptNum).padStart(5, '0');

            const operacionInput = document.querySelector('input[name="operacion"]:checked');
            const isReserva = operacionInput ? operacionInput.value === 'reserva' : false;

            const newTx = {
                id: Date.now().toString() + Math.floor(Math.random()*100), // unique id
                recibo: formattedReceipt,
                type: 'income',
                status: isReserva ? 'reservation' : 'active',
                date: new Date().toISOString(),
                nombre: document.getElementById('nombre').value,
                dpi: document.getElementById('dpi').value,
                telefono: document.getElementById('telefono').value,
                nit: nitValue,
                habitacion: hab,
                fechaEntrada: fEntrada,
                fechaSalida: fSalida,
                pagoMethod: document.querySelector('input[name="pago"]:checked').value,
                monto: parseFloat(document.getElementById('montoIngreso').value),
                descripcion: null,
                adultos: parseInt(document.getElementById('adultos').value) || 1,
                ninos: parseInt(document.getElementById('ninos').value) || 0
            };

            const res = await apiCall('add_transaction', newTx);
            if (res.success) {
                showToast('Check-in registrado exitosamente');
                checkinForm.reset();
                document.getElementById('isCf').checked = true;
                if (nitInput) {
                    nitInput.value = 'CF';
                    nitInput.disabled = true;
                }
                setCheckinDates();
                
                // Receipt Show
                document.getElementById('r-fecha').textContent = formatDate(newTx.date);
                document.getElementById('r-id').textContent = newTx.recibo;
                document.getElementById('r-nombre').textContent = newTx.nombre;
                document.getElementById('r-nit').textContent = newTx.nit;
                document.getElementById('r-habitacion').textContent = newTx.habitacion;
                const hA = newTx.adultos || 1;
                const hN = newTx.ninos || 0;
                document.getElementById('r-huespedes').textContent = `${hA} Adultos, ${hN} Niños`;
                document.getElementById('r-estadia').textContent = `${newTx.fechaEntrada} a ${newTx.fechaSalida}`;
                document.getElementById('r-total').textContent = formatMoney(newTx.monto);
                document.getElementById('r-metodo').textContent = newTx.pagoMethod;
                document.getElementById('receiptModal').classList.remove('hidden');

                await loadData();
                switchTab(isReserva ? 'reservations' : 'dashboard');
            } else {
                alert("Error al guardar: " + res.error);
            }
        });
    }

    // Expense Form
    const expForm = document.getElementById('expenseForm');
    if (expForm) {
        expForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const dateVal = document.getElementById('fechaGasto').value;
            let txDateStr = new Date().toISOString();
            if (dateVal) {
                const [year, month, day] = dateVal.split('-');
                const d = new Date(year, month - 1, day, 12, 0, 0);
                txDateStr = d.toISOString();
            }

            const newTx = {
                id: Date.now().toString() + Math.floor(Math.random()*100),
                type: 'expense',
                date: txDateStr,
                descripcion: document.getElementById('descGasto').value,
                monto: parseFloat(document.getElementById('montoGasto').value)
            };

            const res = await apiCall('add_transaction', newTx);
            if (res.success) {
                showToast('Gasto registrado exitosamente');
                expForm.reset();
                document.getElementById('fechaGasto').valueAsDate = new Date();
                await loadData();
                toggleExpenseForm();
            } else {
                alert("Error al guardar gasto");
            }
        });
    }
});

function setCheckinDates() {
    const today = new Date();
    const tomorrow = new Date();
    tomorrow.setDate(today.getDate() + 1);
    const fEntrada = document.getElementById('fechaEntrada');
    const fSalida = document.getElementById('fechaSalida');
    if(fEntrada) fEntrada.valueAsDate = today;
    if(fSalida) fSalida.valueAsDate = tomorrow;
}

// Authentication
window.handleAuth = async function(e, type) {
    if(e) e.preventDefault();
    const user = type === 'login' ? document.getElementById('authUsername').value : document.getElementById('regUsername').value;
    const pass = type === 'login' ? document.getElementById('authPassword').value : document.getElementById('regPassword').value;

    const res = await apiCall(type, { username: user, password: pass });
    if (res.success) {
        if (type === 'login') {
            localStorage.setItem('hotel_user', res.user);
            localStorage.setItem('hotel_role', res.role);
            currentUser = { username: res.user, role: res.role };
            showToast('Bienvenido ' + res.user);
            showMainApp();
        } else {
            showToast('Usuario creado. Por favor inicia sesión.');
            toggleAuthMode();
        }
    } else {
        alert("Error: " + res.error);
    }
}

window.toggleAuthMode = function() {
    const lf = document.getElementById('loginForm');
    const rf = document.getElementById('registerForm');
    if (lf.style.display === 'none') {
        lf.style.display = 'block';
        rf.style.display = 'none';
    } else {
        lf.style.display = 'none';
        rf.style.display = 'block';
    }
}

window.logout = function() {
    localStorage.removeItem('hotel_user');
    localStorage.removeItem('hotel_role');
    currentUser = null;
    document.getElementById('loginOverlay').style.display = 'flex';
    document.getElementById('appMainContainer').style.display = 'none';
    document.getElementById('loginForm').reset();
    document.getElementById('registerForm').reset();
}

async function showMainApp() {
    document.getElementById('loginOverlay').style.display = 'none';
    document.getElementById('appMainContainer').style.display = 'flex';
    document.getElementById('displayUserName').textContent = currentUser.username;
    document.getElementById('displayRole').textContent = currentUser.role;
    document.getElementById('avatarLetter').textContent = currentUser.username.charAt(0).toUpperCase();
    await loadData();
}

async function loadData() {
    const res = await apiCall('get_data');
    if (res.success) {
        hotelRooms = res.rooms || [];
        transactions = res.transactions || [];
        renderDashboard();
        renderHistory();
        renderReservations();
        renderRoomsMap();
        populateRoomSelect();
    }
}

function switchTab(tabId) {
    document.querySelectorAll('.nav-item').forEach(el => el.classList.remove('active'));
    const n = document.querySelector(`.nav-item[data-tab="${tabId}"]`);
    if(n) n.classList.add('active');

    document.querySelectorAll('.tab-content').forEach(el => el.classList.remove('active'));
    const t = document.getElementById(tabId);
    if(t) t.classList.add('active');
}

function updateDateDisplay() {
    const options = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
    const dateDisp = document.getElementById('currentDate');
    if(dateDisp) dateDisp.textContent = new Date().toLocaleDateString('es-GT', options);
}

function formatMoney(amount) {
    return `Q${parseFloat(amount).toFixed(2)}`;
}

function formatDate(dateString) {
    const date = new Date(dateString);
    return date.toLocaleString('es-GT', {
        day: '2-digit', month: '2-digit', year: 'numeric',
        hour: '2-digit', minute: '2-digit'
    });
}

function renderDashboard() {
    let ingresos = 0;
    let gastos = 0;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    let activeRoomsMap = new Map();

    transactions.forEach(tx => {
        if (tx.type === 'income') {
            ingresos += tx.monto;
            if (tx.status === 'active' && tx.habitacion && tx.fechaSalida) {
                if (!activeRoomsMap.has(tx.habitacion) || new Date(tx.date) > new Date(activeRoomsMap.get(tx.habitacion).date)) {
                    activeRoomsMap.set(tx.habitacion, tx);
                }
            }
        } else {
            gastos += tx.monto;
        }
    });

    const balance = ingresos - gastos;

    document.getElementById('totIngresos').textContent = formatMoney(ingresos);
    document.getElementById('totGastos').textContent = formatMoney(gastos);
    document.getElementById('balanceNeto').textContent = formatMoney(balance);
    document.getElementById('roomsOccupied').textContent = activeRoomsMap.size;

    const roomsGrid = document.getElementById('activeRoomsGrid');
    if(!roomsGrid) return;
    roomsGrid.innerHTML = '';

    if (activeRoomsMap.size === 0) {
        roomsGrid.innerHTML = '<p style="color: var(--text-muted); font-size: 14px; grid-column: 1/-1;">No hay habitaciones ocupadas en este momento.</p>';
    } else {
        const sortedRooms = Array.from(activeRoomsMap.values()).sort((a, b) => String(a.habitacion).localeCompare(String(b.habitacion), undefined, { numeric: true }));

        sortedRooms.forEach(room => {
            const card = document.createElement('div');
            card.className = 'room-card glass';

            const [outYear, outMonth, outDay] = room.fechaSalida.split('-');
            const checkOutDate = new Date(outYear, outMonth - 1, outDay, 0, 0, 0, 0).getTime();
            
            const isLeavingToday = (checkOutDate === today.getTime());
            const isOverdue = (checkOutDate < today.getTime());

            let statusClass = 'style="color: var(--clr-primary); background: rgba(59, 130, 246, 0.1);"';
            let statusText = 'Ocupada';
            if (isOverdue) {
                statusClass = 'style="color: var(--clr-danger); background: rgba(239, 68, 68, 0.1);"';
                statusText = 'Sobrestadía';
            } else if (isLeavingToday) {
                statusClass = 'style="color: var(--clr-warning); background: rgba(245, 158, 11, 0.1);"';
                statusText = 'Sale hoy';
            }

            card.innerHTML = `
                <div class="room-header">
                    <span class="room-number">Hab. ${room.habitacion}</span>
                    <span class="room-status" ${statusClass}>${statusText}</span>
                </div>
                <div class="room-guest"><i class="fa-solid fa-user-check" style="margin-right:6px; color: var(--text-muted);"></i>${room.nombre}</div>
                <div class="room-guest" style="font-size: 11px; margin-top: -6px; margin-bottom: 6px; color: var(--text-muted);"><i class="fa-solid fa-users" style="margin-right:6px;"></i>${room.adultos || 1} Adulto(s), ${room.ninos || 0} Niño(s)</div>
                <div class="room-dates">
                    <i class="fa-regular fa-calendar-days"></i>
                    ${room.fechaEntrada} <i class="fa-solid fa-arrow-right" style="font-size:10px;"></i> ${room.fechaSalida}
                </div>
            `;
            roomsGrid.appendChild(card);
        });
    }

    const recentTx = [...transactions].sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, 5);
    const tbody = document.getElementById('recentTransactionsBody');
    if(!tbody) return;
    tbody.innerHTML = '';

    if (recentTx.length === 0) {
        tbody.innerHTML = '<tr><td colspan="5" style="text-align:center; padding: 30px; color: var(--text-muted);">No hay movimientos recientes</td></tr>';
        return;
    }

    recentTx.forEach(tx => {
        const tr = document.createElement('tr');
        if (tx.type === 'income') {
            tr.innerHTML = `
                <td>${formatDate(tx.date)}</td>
                <td><span class="badge income">Ingreso</span></td>
                <td><strong>${tx.habitacion}</strong> - ${tx.nombre}</td>
                <td>${tx.pagoMethod}</td>
                <td style="display: flex; justify-content: space-between; align-items: center;">
                    <span class="val-positive">+${formatMoney(tx.monto)}</span>
                    <button class="btn btn-sm btn-outline" style="padding: 2px 8px; font-size: 11px; border:none;" onclick="reprintReceipt('${tx.id}')" title="Reimprimir"><i class="fa-solid fa-print"></i></button>
                </td>
            `;
        } else {
            tr.innerHTML = `
                <td>${formatDate(tx.date)}</td>
                <td><span class="badge expense">Gasto</span></td>
                <td>${tx.descripcion}</td>
                <td>-</td>
                <td class="val-negative">-${formatMoney(tx.monto)}</td>
            `;
        }
        tbody.appendChild(tr);
    });
}

function renderHistory(filter = 'all') {
    const tbody = document.getElementById('historyTableBody');
    if(!tbody) return;
    tbody.innerHTML = '';

    let filteredTx = [...transactions].sort((a, b) => new Date(b.date) - new Date(a.date));
    if (filter !== 'all') {
        filteredTx = filteredTx.filter(tx => tx.type === filter);
    }

    if (filteredTx.length === 0) {
        tbody.innerHTML = '<tr><td colspan="5" style="text-align:center; padding: 40px; color: var(--text-muted);">No hay registros para mostrar</td></tr>';
        return;
    }

    filteredTx.forEach(tx => {
        const tr = document.createElement('tr');
        if (tx.type === 'income') {
            tr.innerHTML = `
                <td>${formatDate(tx.date)}</td>
                <td><span class="badge income">Ingreso</span></td>
                <td>
                    <div style="font-weight: 500">${tx.nombre}</div>
                    <div style="font-size: 12px; color: var(--text-muted)">Hab. ${tx.habitacion}</div>
                    ${tx.fechaEntrada ? `<div style="font-size: 12px; margin-top: 4px; color: var(--clr-primary)"><i class="fa-regular fa-calendar" style="margin-right:4px;"></i>${tx.fechaEntrada} a ${tx.fechaSalida}</div>` : ''}
                </td>
                <td>
                    <div>Pago: ${tx.pagoMethod}</div>
                    <div style="font-size: 12px; color: var(--text-muted)">NIT: ${tx.nit} | Tel: ${tx.telefono || 'N/A'}</div>
                </td>
                <td style="display: flex; justify-content: space-between; align-items: center;">
                    <span class="val-positive">+${formatMoney(tx.monto)}</span>
                    <button class="btn btn-sm btn-outline" style="padding: 4px 8px; font-size: 11px; margin-left: 12px;" onclick="reprintReceipt('${tx.id}')" title="Reimprimir Ticket"><i class="fa-solid fa-print"></i></button>
                </td>
            `;
        } else {
            tr.innerHTML = `
                <td>${formatDate(tx.date)}</td>
                <td><span class="badge expense">Gasto</span></td>
                <td>${tx.descripcion}</td>
                <td>-</td>
                <td class="val-negative">-${formatMoney(tx.monto)}</td>
            `;
        }
        tbody.appendChild(tr);
    });
}

function showToast(message) {
    const toast = document.getElementById('toast');
    if(!toast) return;
    document.getElementById('toastMessage').textContent = message;
    toast.classList.remove('hidden');
    setTimeout(() => toast.classList.add('show'), 10);
    setTimeout(() => {
        toast.classList.remove('show');
        setTimeout(() => toast.classList.add('hidden'), 400); 
    }, 3000);
}

window.clearData = async function () {
    if (currentUser && currentUser.role !== 'admin') {
        alert("Solo administradores pueden vaciar la base de datos.");
        return;
    }
    if (confirm('¿Estás seguro de que deseas borrar ABSOLUTAMENTE TODO el historial en la base de datos? Esta acción no se puede deshacer.')) {
        const res = await apiCall('clear_data');
        if (res.success) {
            await loadData();
            showToast('Datos eliminados de la BD correctamente');
        } else {
            alert('Error al borrar: ' + res.error);
        }
    }
}

window.toggleExpenseForm = function () {
    const formContainer = document.getElementById('expenseFormContainer');
    if(!formContainer) return;
    if (formContainer.style.display === 'none') {
        formContainer.style.display = 'block';
        document.getElementById('fechaGasto').valueAsDate = new Date();
    } else {
        formContainer.style.display = 'none';
    }
}

window.closeReceipt = function () {
    document.getElementById('receiptModal').classList.add('hidden');
}

window.reprintReceipt = function (id) {
    const tx = transactions.find(t => t.id === id);
    if (!tx || tx.type !== 'income') return;
    document.getElementById('r-fecha').textContent = formatDate(tx.date);
    document.getElementById('r-id').textContent = tx.recibo || tx.id.slice(-6);
    document.getElementById('r-nombre').textContent = tx.nombre;
    document.getElementById('r-nit').textContent = tx.nit;
    document.getElementById('r-habitacion').textContent = tx.habitacion;
    const hA = tx.adultos || 1;
    const hN = tx.ninos || 0;
    document.getElementById('r-huespedes').textContent = `${hA} Adultos, ${hN} Niños`;
    document.getElementById('r-estadia').textContent = `${tx.fechaEntrada || '-'} a ${tx.fechaSalida || '-'}`;
    document.getElementById('r-total').textContent = formatMoney(tx.monto);
    document.getElementById('r-metodo').textContent = tx.pagoMethod;
    document.getElementById('receiptModal').classList.remove('hidden');
}

window.promptAddRoom = async function () {
    const roomName = prompt("Ingresa el número o nombre de la nueva habitación:");
    if (roomName && roomName.trim() !== '') {
        const res = await apiCall('add_room', { room: roomName.trim() });
        if (res.success) {
            await loadData();
            showToast('Habitación añadida a la BD');
        } else {
            alert(res.error || 'Error al añadir habitación');
        }
    }
}

window.promptRemoveRoom = async function () {
    const roomName = prompt("Ingresa el número o nombre de la habitación a eliminar:");
    if (roomName && roomName.trim() !== '') {
        const isOccupied = transactions.some(tx => tx.type === 'income' && tx.status === 'active' && tx.habitacion === roomName.trim());
        if (isOccupied) {
            alert('No puedes eliminar una habitación ocupada.');
            return;
        }
        const res = await apiCall('remove_room', { room: roomName.trim() });
        if (res.success) {
            await loadData();
            showToast('Habitación eliminada de la BD');
        } else {
            alert('Error o la habitación no existe en BD');
        }
    }
}

function populateRoomSelect() {
    const select = document.getElementById('habitacion');
    if (!select) return;
    const currentVal = select.value;
    select.innerHTML = '<option value="">Seleccione habitación...</option>';

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    let activeRoomsMap = new Map();

    transactions.forEach(tx => {
        if (tx.type === 'income' && tx.status === 'active' && tx.habitacion && tx.fechaSalida) {
            if (!activeRoomsMap.has(tx.habitacion) || new Date(tx.date) > new Date(activeRoomsMap.get(tx.habitacion).date)) {
                activeRoomsMap.set(tx.habitacion, tx);
            }
        }
    });

    const operacionInput = document.querySelector('input[name="operacion"]:checked');
    const isReserva = operacionInput ? operacionInput.value === 'reserva' : false;

    const sortedRooms = [...hotelRooms].sort((a, b) => String(a).localeCompare(String(b), undefined, { numeric: true }));
    sortedRooms.forEach(room => {
        if (isReserva || !activeRoomsMap.has(room)) {
            const opt = document.createElement('option');
            opt.value = room;
            opt.textContent = `Hab. ${room}`;
            select.appendChild(opt);
        }
    });

    if (currentVal && (!activeRoomsMap.has(currentVal) || isReserva)) {
        select.value = currentVal;
    }
}

function renderRoomsMap() {
    const grid = document.getElementById('fullRoomsGrid');
    if (!grid) return;
    grid.innerHTML = '';

    const sortedRooms = [...hotelRooms].sort((a, b) => String(a).localeCompare(String(b), undefined, { numeric: true }));
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    let activeRoomsMap = new Map();

    transactions.forEach(tx => {
        if (tx.type === 'income' && tx.status === 'active' && tx.habitacion && tx.fechaSalida) {
            if (!activeRoomsMap.has(tx.habitacion) || new Date(tx.date) > new Date(activeRoomsMap.get(tx.habitacion).date)) {
                activeRoomsMap.set(tx.habitacion, tx);
            }
        }
    });

    sortedRooms.forEach(roomNumber => {
        const isActive = activeRoomsMap.has(roomNumber);
        const card = document.createElement('div');

        if (isActive) {
            const tx = activeRoomsMap.get(roomNumber);
            const [outYear, outMonth, outDay] = tx.fechaSalida.split('-');
            const checkOutDate = new Date(outYear, outMonth - 1, outDay, 0, 0, 0, 0).getTime();
            
            const isLeavingToday = (checkOutDate === today.getTime());
            const isOverdue = (checkOutDate < today.getTime());

            let statusStyle = 'color: var(--clr-primary); background: rgba(59, 130, 246, 0.1);';
            let statusText = 'Ocupada';
            let borderColor = 'var(--clr-primary)';

            if (isOverdue) {
                statusStyle = 'color: var(--clr-danger); background: rgba(239, 68, 68, 0.1);';
                statusText = 'Sobrestadía';
                borderColor = 'var(--clr-danger)';
            } else if (isLeavingToday) {
                statusStyle = 'color: var(--clr-warning); background: rgba(245, 158, 11, 0.1);';
                statusText = 'Sale Hoy';
                borderColor = 'var(--clr-warning)';
            }

            card.className = 'room-card glass';
            card.style.borderLeftColor = borderColor;
            card.innerHTML = `
                <div class="room-header">
                    <span class="room-number">Hab. ${roomNumber}</span>
                    <span class="room-status" style="${statusStyle}">${statusText}</span>
                </div>
                <div class="room-guest"><i class="fa-solid fa-user-check" style="margin-right:6px;"></i>${tx.nombre}</div>
                <div class="room-guest" style="font-size: 11px; margin-top: -6px; margin-bottom: 6px; color: var(--text-muted);"><i class="fa-solid fa-users" style="margin-right:6px;"></i>${tx.adultos || 1} Adulto(s), ${tx.ninos || 0} Niño(s)</div>
                <div class="room-dates">Salida: ${tx.fechaSalida}</div>
                <div style="margin-top: 12px;">
                    <button class="btn btn-sm btn-outline" style="width:100%; border-color:${borderColor}; color:${borderColor};" onclick="checkoutRoom('${tx.id}')">Marcar Salida / Limpieza</button>
                </div>
            `;
        } else {
            card.className = 'room-card glass';
            card.style.borderLeftColor = 'var(--clr-success)';
            card.innerHTML = `
                <div class="room-header">
                    <span class="room-number">Hab. ${roomNumber}</span>
                    <span class="room-status" style="color: var(--clr-success); background: rgba(16, 185, 129, 0.1);">Libre</span>
                </div>
                <div class="room-guest" style="color:var(--text-muted);">Lista para usar</div>
                <div style="margin-top: 12px;">
                    <button class="btn btn-sm btn-outline" style="width:100%; border-color:var(--clr-success); color:var(--clr-success);" onclick="switchTab('checkin'); document.getElementById('habitacion').value='${roomNumber}';">Registrar Ingreso</button>
                </div>
            `;
        }
        grid.appendChild(card);
    });
}

window.checkoutRoom = async function (txId) {
    if (confirm('¿Marcar la salida de este huésped?')) {
        const res = await apiCall('update_status', { id: txId, status: 'completed' });
        if (res.success) {
            await loadData();
            showToast('Salida registrada en BD');
        } else {
            alert('Error: ' + res.error);
        }
    }
}

function renderReservations() {
    const tbody = document.getElementById('reservationsTableBody');
    if (!tbody) return;
    tbody.innerHTML = '';
    let reservas = transactions.filter(tx => tx.type === 'income' && tx.status === 'reservation');
    reservas.sort((a, b) => new Date(a.fechaEntrada) - new Date(b.fechaEntrada));

    if (reservas.length === 0) {
        tbody.innerHTML = '<tr><td colspan="5" style="text-align:center; padding: 30px; color: var(--text-muted);">No hay reservas a futuro pendientes.</td></tr>';
        return;
    }
    reservas.forEach(tx => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td><strong style="color:var(--clr-primary)">${tx.fechaEntrada}</strong><br><span style="font-size:12px;color:var(--text-muted)">al ${tx.fechaSalida}</span></td>
            <td><strong>${tx.nombre}</strong><br><span style="font-size:12px;color:var(--text-muted)">NIT: ${tx.nit} | Tel: ${tx.telefono || '-'}</span></td>
            <td><span style="padding:4px 8px; background:rgba(255,255,255,0.05); border-radius:4px; font-weight:bold;">${tx.habitacion}</span></td>
            <td><span class="val-positive">+${formatMoney(tx.monto)}</span><br><span style="font-size:12px;color:var(--text-muted)">${tx.pagoMethod}</span></td>
            <td><button class="btn btn-sm btn-primary" onclick="confirmarReserva('${tx.id}')">Hacer Check-in</button></td>
        `;
        tbody.appendChild(tr);
    });
}

window.confirmarReserva = async function (txId) {
    if (confirm('¿El cliente ya llegó y deseas hacer el Check-in oficial?')) {
        const res = await apiCall('update_status', { id: txId, status: 'active' });
        if (res.success) {
            await loadData();
            switchTab('dashboard');
            showToast('Check-in completado en BD');
        } else {
            alert('Error: ' + res.error);
        }
    }
}

window.generarCierre = function () {
    const midnight = new Date();
    midnight.setHours(0, 0, 0, 0);

    let totalEfectivo = 0, totalTarjeta = 0, totalTransf = 0;
    let totalIngresos = 0, totalGastos = 0;

    transactions.forEach(tx => {
        const txDate = new Date(tx.date);
        txDate.setHours(0, 0, 0, 0);
        if (txDate.getTime() === midnight.getTime()) {
            if (tx.type === 'income') {
                totalIngresos += tx.monto;
                if (tx.pagoMethod === 'Efectivo') totalEfectivo += tx.monto;
                else if (tx.pagoMethod === 'Tarjeta') totalTarjeta += tx.monto;
                else totalTransf += tx.monto;
            } else if (tx.type === 'expense') {
                totalGastos += tx.monto;
            }
        }
    });

    const balance = totalIngresos - totalGastos;
    document.getElementById('cierre-ingresos').textContent = formatMoney(totalIngresos);
    document.getElementById('cierre-gastos').textContent = formatMoney(totalGastos);
    document.getElementById('cierre-efectivo').textContent = formatMoney(totalEfectivo);
    document.getElementById('cierre-tarjeta').textContent = formatMoney(totalTarjeta);
    document.getElementById('cierre-transferencia').textContent = formatMoney(totalTransf);
    document.getElementById('cierre-balance').textContent = formatMoney(balance);
    document.getElementById('cierreModal').classList.remove('hidden');
}
