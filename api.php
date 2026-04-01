<?php
// Configuración CORS
header("Access-Control-Allow-Origin: *");
header("Access-Control-Allow-Methods: GET, POST, OPTIONS");
header("Access-Control-Allow-Headers: Content-Type");
header('Content-Type: application/json');

if ($_SERVER['REQUEST_METHOD'] == 'OPTIONS') {
    exit(0);
}

// Configuración de la base de datos MySQL (Hostinger)
$host = "localhost";
$dbname = "u757057265_almaruna";
$username = "u757057265_almaruna";
$password = "?9pl?Ix?Bv"; // Clave de la BD

try {
    $conn = new PDO("mysql:host=$host;dbname=$dbname;charset=utf8", $username, $password);
    $conn->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
} catch(PDOException $e) {
    echo json_encode(['success' => false, 'error' => "Connection failed: " . $e->getMessage()]);
    exit;
}

$action = isset($_GET['action']) ? $_GET['action'] : '';
$data = json_decode(file_get_contents('php://input'), true);

switch ($action) {
    case 'init':
        try {
            // Usuarios
            $conn->exec("CREATE TABLE IF NOT EXISTS users (
                id INT AUTO_INCREMENT PRIMARY KEY,
                username VARCHAR(50) UNIQUE NOT NULL,
                password VARCHAR(255) NOT NULL,
                role VARCHAR(20) DEFAULT 'admin'
            )");

            // Verificamos si hay al menos un usuario, si no, creamos el default
            $stmt = $conn->query("SELECT COUNT(*) FROM users");
            if ($stmt->fetchColumn() == 0) {
                $hash = password_hash("admin", PASSWORD_DEFAULT);
                $conn->exec("INSERT INTO users (username, password, role) VALUES ('admin', '$hash', 'admin')");
            }

            // Habitaciones
            $conn->exec("CREATE TABLE IF NOT EXISTS rooms (
                id INT AUTO_INCREMENT PRIMARY KEY,
                room_number VARCHAR(20) UNIQUE NOT NULL
            )");

            // Transacciones
            $conn->exec("CREATE TABLE IF NOT EXISTS transactions (
                id VARCHAR(50) PRIMARY KEY,
                recibo VARCHAR(20),
                type VARCHAR(20) NOT NULL,
                status VARCHAR(20) DEFAULT 'completed',
                tx_date DATETIME NOT NULL,
                nombre VARCHAR(150),
                dpi VARCHAR(20),
                telefono VARCHAR(30),
                nit VARCHAR(20),
                habitacion VARCHAR(20),
                fechaEntrada DATE,
                fechaSalida DATE,
                pagoMethod VARCHAR(50),
                monto DECIMAL(10,2) NOT NULL,
                descripcion TEXT,
                adultos INT DEFAULT 1,
                ninos INT DEFAULT 0
            )");
            // Ensure backwards compatibility by adding columns if table already exists
            try { $conn->exec("ALTER TABLE transactions ADD COLUMN adultos INT DEFAULT 1"); } catch(Exception $e) {}
            try { $conn->exec("ALTER TABLE transactions ADD COLUMN ninos INT DEFAULT 0"); } catch(Exception $e) {}

            echo json_encode(['success' => true, 'message' => 'Base de datos inicializada correctamente.']);
        } catch(PDOException $e) {
            echo json_encode(['success' => false, 'error' => $e->getMessage()]);
        }
        break;

    case 'login':
        $user = $data['username'] ?? '';
        $pass = $data['password'] ?? '';
        
        $stmt = $conn->prepare("SELECT * FROM users WHERE username = :u");
        $stmt->execute([':u' => $user]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        if ($row && password_verify($pass, $row['password'])) {
            echo json_encode(['success' => true, 'user' => $row['username'], 'role' => $row['role']]);
        } else {
            echo json_encode(['success' => false, 'error' => 'Usuario o contraseña incorrectos']);
        }
        break;

    case 'register':
        $user = $data['username'] ?? '';
        $pass = $data['password'] ?? '';
        
        if (empty($user) || empty($pass)) {
            echo json_encode(['success' => false, 'error' => 'Datos incompletos']);
            exit;
        }

        $hash = password_hash($pass, PASSWORD_DEFAULT);
        try {
            $stmt = $conn->prepare("INSERT INTO users (username, password, role) VALUES (:u, :p, 'user')");
            $stmt->execute([':u' => $user, ':p' => $hash]);
            echo json_encode(['success' => true]);
        } catch (PDOException $e) {
            echo json_encode(['success' => false, 'error' => 'El usuario ya existe']);
        }
        break;

    case 'get_data':
        try {
            $roomsStmt = $conn->query("SELECT room_number FROM rooms");
            $rooms = $roomsStmt->fetchAll(PDO::FETCH_COLUMN);

            $txStmt = $conn->query("SELECT * FROM transactions ORDER BY tx_date DESC");
            $transactions = $txStmt->fetchAll(PDO::FETCH_ASSOC);
            
            // Format datetime for JS compatibility
            foreach ($transactions as &$tx) {
                // MySQL DATETIME 'YYYY-MM-DD HH:MM:SS' to ISO8601 'YYYY-MM-DDTHH:MM:SSZ' conceptually handles it 
                // but simpler to just map db columns to js keys
                $tx['date'] = str_replace(' ', 'T', $tx['tx_date']);
                unset($tx['tx_date']);
                $tx['monto'] = floatval($tx['monto']); // Ensure float
            }

            echo json_encode(['success' => true, 'rooms' => $rooms, 'transactions' => $transactions]);
        } catch(PDOException $e) {
            echo json_encode(['success' => false, 'error' => $e->getMessage()]);
        }
        break;

    case 'add_room':
        $room = $data['room'] ?? '';
        if ($room) {
            try {
                $stmt = $conn->prepare("INSERT INTO rooms (room_number) VALUES (:rn)");
                $stmt->execute([':rn' => $room]);
                echo json_encode(['success' => true]);
            } catch (PDOException $e) {
                echo json_encode(['success' => false, 'error' => 'Habitación repetida u otro error']);
            }
        }
        break;

    case 'remove_room':
        $room = $data['room'] ?? '';
        if ($room) {
            $stmt = $conn->prepare("DELETE FROM rooms WHERE room_number = :rn");
            $stmt->execute([':rn' => $room]);
            echo json_encode(['success' => true]);
        }
        break;

    case 'add_transaction':
        try {
            $stmt = $conn->prepare("INSERT INTO transactions 
                (id, recibo, type, status, tx_date, nombre, dpi, telefono, nit, habitacion, fechaEntrada, fechaSalida, pagoMethod, monto, descripcion, adultos, ninos) 
                VALUES 
                (:id, :recibo, :type, :status, :tx_date, :nombre, :dpi, :telefono, :nit, :habitacion, :fechaEntrada, :fechaSalida, :pagoMethod, :monto, :descripcion, :adultos, :ninos)");

            $dt = str_replace('T', ' ', substr($data['date'], 0, 19)); // Clean JS ISO strong

            $stmt->execute([
                ':id' => $data['id'],
                ':recibo' => $data['recibo'] ?? null,
                ':type' => $data['type'],
                ':status' => $data['status'] ?? 'completed',
                ':tx_date' => $dt,
                ':nombre' => $data['nombre'] ?? null,
                ':dpi' => $data['dpi'] ?? null,
                ':telefono' => $data['telefono'] ?? null,
                ':nit' => $data['nit'] ?? null,
                ':habitacion' => $data['habitacion'] ?? null,
                ':fechaEntrada' => empty($data['fechaEntrada']) ? null : $data['fechaEntrada'],
                ':fechaSalida'  => empty($data['fechaSalida'])  ? null : $data['fechaSalida'],
                ':pagoMethod' => $data['pagoMethod'] ?? null,
                ':monto' => $data['monto'],
                ':descripcion' => $data['descripcion'] ?? null,
                ':adultos' => $data['adultos'] ?? 1,
                ':ninos' => $data['ninos'] ?? 0
            ]);
            echo json_encode(['success' => true]);
        } catch(PDOException $e) {
            echo json_encode(['success' => false, 'error' => $e->getMessage()]);
        }
        break;

    case 'update_status':
        $id = $data['id'] ?? '';
        $new_status = $data['status'] ?? '';
        if ($id && $new_status) {
            $stmt = $conn->prepare("UPDATE transactions SET status = :s WHERE id = :id");
            $stmt->execute([':s' => $new_status, ':id' => $id]);
            echo json_encode(['success' => true]);
        }
        break;

    case 'clear_data':
        try {
            $conn->exec("TRUNCATE TABLE transactions");
            echo json_encode(['success' => true]);
        } catch(PDOException $e) {
            echo json_encode(['success' => false, 'error' => $e->getMessage()]);
        }
        break;

    default:
        echo json_encode(['success' => false, 'error' => 'Acción no válida']);
        break;
}
?>
