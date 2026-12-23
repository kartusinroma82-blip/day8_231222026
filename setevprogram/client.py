import socket
import json
import time

# --- Настройки: должны совпадать с клиентом ---
SERVER_PORT = 9999
BUFFER_SIZE = 1024


def send_json(sock: socket.socket, data: dict, addr: tuple) -> None:
    """Сериализует словарь в JSON и отправляет по UDP."""
    sock.sendto(json.dumps(data).encode("utf-8"), addr)


def recv_json(sock: socket.socket) -> tuple[dict | None, tuple | None]:
    """Принимает один UDP-пакет.

    Возвращает (данные, адрес). Без settimeout сервер просто блокируется,
    пока пакет не придёт — для нашего демо это нормально.
    """
    try:
        data, addr = sock.recvfrom(BUFFER_SIZE)
        return json.loads(data.decode("utf-8")), addr
    except (json.JSONDecodeError, UnicodeDecodeError):
        # Битый или не-JSON пакет — не роняем сервер, просто игнорируем
        print("[СЕРВЕР] Получен некорректный пакет, игнорирую")
        return None, None


def run_server():
    # SOCK_DGRAM = UDP: сервер не «слушает соединения», как TCP,
    # а просто получает отдельные дейтаграммы от кого угодно
    server_socket = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    server_socket.bind(("", SERVER_PORT))
    print(f"[СЕРВЕР] Запущен на порту {SERVER_PORT}, жду пакеты...")

    # --- Состояние сессии ---
    connected = False
    expected_seq = 0          # какой пакет ждём следующим
    received_chunks: dict[int, str] = {}   # seq -> кусок текста
    message = ""

    while True:
        packet, addr = recv_json(server_socket)
        if packet is None:
            continue

        ptype = packet.get("type")

        # --- Рукопожатие ---
        if ptype == "SYN":
            print(f"[СЕРВЕР] SYN от {addr}, отвечаю SYN_ACK")
            send_json(server_socket, {"type": "SYN_ACK"}, addr)
            connected = True
            expected_seq = 0
            received_chunks = {}

        # --- Данные ---
        elif ptype == "DATA":
            if not connected:
                # Данные без handshake — игнорируем
                print("[СЕРВЕР] DATA без установленной сессии, игнорирую")
                continue

            seq = packet.get("seq")
            payload = packet.get("payload", "")

            # Защита от дубликатов: из-за ретрансляций клиента
            # один и тот же пакет может прийти дважды и более раз
            if seq == expected_seq:
                received_chunks[seq] = payload
                print(f"[СЕРВЕР] Принял пакет {seq}: {payload!r}")
                expected_seq += 1
            elif seq in received_chunks:
                # Уже видели этот пакет — это повторная отправка,
                # просто подтверждаем ещё раз, данные не дублируем
                print(f"[СЕРВЕР] Дубликат пакета {seq}, повторно подтверждаю")
            else:
                # Пакет из будущего (потерялся предыдущий) — просто ждём,
                # клиент сам перешлёт пропущенный по таймауту
                print(f"[СЕРВЕР] Внезапный пакет {seq} (ожидал {expected_seq}), игнорирую")

            # ACK отправляем ВСЕГДА на DATA — даже на дубликат,
            # иначе клиент зависнет в ожидании подтверждения
            send_json(server_socket, {"type": "ACK", "ack_num": seq}, addr)

        # --- Завершение ---
        elif ptype == "FIN":
            print("[СЕРВЕР] FIN, закрываю сессию")
            # Собираем сообщение из кусков в правильном порядке
            message = "".join(received_chunks[i] for i in sorted(received_chunks))
            print(f"[СЕРВЕР] Итоговое сообщение: {message!r}")
            send_json(server_socket, {"type": "FIN_ACK"}, addr)
            connected = False


if __name__ == "__main__":
    run_server()
