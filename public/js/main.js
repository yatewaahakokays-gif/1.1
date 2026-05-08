// 全局变量
let token = localStorage.getItem('token');
let isDeleteMode = false;
let adminPassword = ''; // 添加管理员密码存储
let roomToDelete = null; // 存储待删除的房间ID
let roomToDeleteName = ''; // 存储待删除的房间名称
let isSelectMode = false; // 添加选择模式状态
let socket = null; // 添加 socket 变量
let roomsData = new Map(); // 存储房间数据，包括未读状态和更新时间

// 页面元素
const loginPage = document.getElementById('loginPage');
const adminPage = document.getElementById('adminPage');
const loginForm = document.getElementById('loginForm');
const createRoomForm = document.getElementById('createRoomForm');
const roomsList = document.getElementById('roomsList');
const changeCredentialsBtn = document.getElementById('changeCredentialsBtn');
const changeCredentialsModal = document.getElementById('changeCredentialsModal');
const changeCredentialsForm = document.getElementById('changeCredentialsForm');
const deleteConfirmModal = document.getElementById('deleteConfirmModal');
const confirmDeleteBtn = document.getElementById('confirmDelete');
const cancelDeleteBtn = document.getElementById('cancelDelete');
const deleteRoomNameSpan = document.getElementById('deleteRoomName');
const selectModeBtn = document.getElementById('selectModeBtn');
const deleteSelectedBtn = document.getElementById('deleteSelectedBtn');
const selectAllBtn = document.getElementById('selectAllBtn');

// 获取重定向URL
const urlParams = new URLSearchParams(window.location.search);
const redirectUrl = urlParams.get('redirect');

// 安全日志相关
const securityLogsBtn = document.getElementById('securityLogsBtn');
const securityLogsModal = document.getElementById('securityLogsModal');
const closeSecurityLogsBtn = document.getElementById('closeSecurityLogs');
const logTypeFilter = document.getElementById('logTypeFilter');
const refreshLogsBtn = document.getElementById('refreshLogs');
const securityLogsContainer = document.getElementById('securityLogs');
const bannedIPsContainer = document.getElementById('bannedIPs');

// 搜索和滚动功能
const roomSearch = document.getElementById('roomSearch');
const scrollToRoomBtn = document.getElementById('scrollToRoom');

function scrollToRoom(roomId) {
    const roomElements = document.querySelectorAll('.room-item');
    let targetRoom = null;
    const searchInput = document.getElementById('roomSearch');
    
    // 移除之前的错误状态
    searchInput.classList.remove('error');
    const existingError = document.querySelector('.search-error');
    if (existingError) {
        existingError.remove();
    }

    // 移除所有高亮
    roomElements.forEach(room => {
        room.classList.remove('highlight');
    });

    // 查找目标房间
    roomElements.forEach(room => {
        const roomIdElement = room.querySelector('.room-id');
        if (roomIdElement && roomIdElement.textContent === roomId) {
            targetRoom = room;
        }
    });

    if (targetRoom) {
        // 添加高亮效果
        targetRoom.classList.add('highlight');
        
        // 滚动到目标房间
        targetRoom.scrollIntoView({
            behavior: 'smooth',
            block: 'center'
        });

        // 2秒后移除高亮效果
        setTimeout(() => {
            targetRoom.classList.remove('highlight');
        }, 2000);
    } else {
        // 显示错误提示
        searchInput.classList.add('error');
        const errorDiv = document.createElement('div');
        errorDiv.className = 'search-error';
        errorDiv.textContent = '해당 방을 찾을 수 없습니다';
        document.querySelector('.search-container').appendChild(errorDiv);
        
        // 添加动画类
        setTimeout(() => {
            errorDiv.classList.add('show');
        }, 10);

        // 3秒后移除错误提示
        setTimeout(() => {
            searchInput.classList.remove('error');
            errorDiv.classList.remove('show');
            setTimeout(() => {
                errorDiv.remove();
            }, 200);
        }, 3000);
    }
}

// 搜索按钮点击事件
scrollToRoomBtn.addEventListener('click', () => {
    const searchValue = roomSearch.value.trim();
    if (searchValue) {
        scrollToRoom(searchValue);
    }
});

// 回车键触发搜索
roomSearch.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
        const searchValue = roomSearch.value.trim();
        if (searchValue) {
            scrollToRoom(searchValue);
        }
    }
});

// 选择模式切换
selectModeBtn.addEventListener('click', () => {
    isSelectMode = !isSelectMode;
    selectModeBtn.classList.toggle('active');
    selectModeBtn.textContent = isSelectMode ? '취소' : '선택';  // 修改按钮文本
    deleteSelectedBtn.classList.toggle('show');
    selectAllBtn.classList.toggle('show');
    
    // 显示或隐藏复选框
    document.querySelectorAll('.room-checkbox').forEach(checkbox => {
        checkbox.classList.toggle('show');
    });
    
    // 如果退出选择模式，清除所有选择
    if (!isSelectMode) {
        document.querySelectorAll('.room-item').forEach(item => {
            item.classList.remove('selected');
            item.querySelector('.room-checkbox').checked = false;
        });
        updateSelectedCount();
    }
});

// 全选按钮点击事件
selectAllBtn.addEventListener('click', () => {
    const checkboxes = document.querySelectorAll('.room-checkbox');
    const allChecked = Array.from(checkboxes).every(checkbox => checkbox.checked);
    
    checkboxes.forEach(checkbox => {
        checkbox.checked = !allChecked;
        const roomItem = checkbox.closest('.room-item');
        roomItem.classList.toggle('selected', !allChecked);
    });
    
    // 更新全选按钮文本
    selectAllBtn.textContent = allChecked ? '전체 선택' : '전체 해제';
    updateSelectedCount();
});

// 更新选中数量的函数
function updateSelectedCount() {
    const selectedCount = document.querySelectorAll('.room-checkbox:checked').length;
    deleteSelectedBtn.textContent = `선택 삭제 ${selectedCount > 0 ? `(${selectedCount})` : ''}`;
}

// 切换聊天室选择状态
function toggleRoomSelection(checkbox) {
    const roomItem = checkbox.closest('.room-item');
    roomItem.classList.toggle('selected', checkbox.checked);
    updateSelectedCount();
    
    // 检查是否全部选中，更新全选按钮文本
    const checkboxes = document.querySelectorAll('.room-checkbox');
    const allChecked = Array.from(checkboxes).every(checkbox => checkbox.checked);
    selectAllBtn.textContent = allChecked ? '전체 해제' : '전체 선택';
}

// 批量删除选中的聊天室
deleteSelectedBtn.addEventListener('click', async () => {
    const selectedRooms = document.querySelectorAll('.room-checkbox:checked');
    if (selectedRooms.length === 0) {
        showNotification('삭제할 채팅방을 선택해주세요', 'error');
        return;
    }

    if (!confirm(`선택한 ${selectedRooms.length}개의 채팅방을 삭제하시겠습니까?`)) {
        return;
    }

    try {
        const deletePromises = Array.from(selectedRooms).map(checkbox => {
            const roomId = checkbox.getAttribute('data-room-id');
            return fetch(`/api/chat/rooms/${roomId}`, {
                method: 'DELETE',
                headers: {
                    'Authorization': `Bearer ${token}`
                }
            });
        });

        await Promise.all(deletePromises);
        showNotification(`${selectedRooms.length}개의 채팅방이 삭제되었습니다`);
        
        // 退出选择模式并重新加载列表
        selectModeBtn.click();
        loadRooms();
    } catch (error) {
        console.error('Batch delete rooms failed:', error);
        showNotification('채팅방 삭제 중 오류가 발생했습니다', 'error');
    }
});

// 检查登录状态
async function checkAuth() {
    if (!token) {
        showLoginPage();
        return;
    }

    try {
        const response = await fetch('/api/auth/verify', {
            headers: {
                'Authorization': `Bearer ${token}`
            }
        });
        const data = await response.json();

        if (data.isValid) {
            if (redirectUrl) {
                window.location.href = redirectUrl;
                return;
            }
            showAdminPage();
            loadRooms();
        } else {
            localStorage.removeItem('token');
            showLoginPage();
        }
    } catch (error) {
        console.error('Auth check failed:', error);
        localStorage.removeItem('token');
        showLoginPage();
    }
}

// 登录处理
loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitButton = loginForm.querySelector('button[type="submit"]');
    const originalText = submitButton.textContent;
    
    // 禁用按钮，显示加载状态
    submitButton.disabled = true;
    submitButton.textContent = '로그인 중...';

    const username = document.getElementById('username').value;
    const password = document.getElementById('password').value;

    try {
        const response = await fetch('/api/auth/login', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ username, password })
        });

        let data;
        const contentType = response.headers.get('content-type');
        if (contentType && contentType.includes('application/json')) {
            data = await response.json();
        } else {
            // 如果不是 JSON 响应，获取文本
            const text = await response.text();
            throw new Error(text);
        }

        if (response.ok) {
            token = data.token;
            adminPassword = password; // 保存管理员密码
            localStorage.setItem('token', token);
            localStorage.setItem('adminPassword', password); // 保存到localStorage
            document.cookie = `token=${token}; path=/; max-age=86400`;
            
            if (redirectUrl) {
                window.location.href = redirectUrl;
                return;
            }
            showAdminPage();
            loadRooms();
        } else {
            showNotification(data.message || '로그인 실패', 'error');
        }
    } catch (error) {
        console.error('Login failed:', error);
        // 处理速率限制错误
        if (error.message.includes('请求过于频繁')) {
            showNotification('로그인 시도가 너무 많습니다. 잠시 후 다시 시도해주세요', 'error');
        } else {
            showNotification('로그인 실패, 다시 시도해주세요', 'error');
        }
    } finally {
        // 恢复按钮状态
        submitButton.disabled = false;
        submitButton.textContent = originalText;
    }
});

// 创建聊天室
createRoomForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitButton = createRoomForm.querySelector('button[type="submit"]');
    const originalText = submitButton.textContent;
    const nameInput = document.getElementById('roomName');
    const roomIdInput = document.getElementById('roomId');
    const name = nameInput.value.trim();
    const roomId = roomIdInput.value.trim();

    // 输入验证
    if (name.length < 2 || name.length > 50) {
        showNotification('채팅방 이름은 2~50자 사이여야 합니다', 'error');
        return;
    }

    if (!roomId.match(/^[a-zA-Z0-9]{3,7}$/)) {
        showNotification('채팅방 ID는 3-7자리의 영문/숫자만 가능합니다', 'error');
        return;
    }

    // 禁用按钮，显示加载状态
    submitButton.disabled = true;
    submitButton.textContent = '생성 중...';
    
    try {
        const response = await fetch('/api/chat/rooms', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({ name, roomId })
        });

        let data;
        const contentType = response.headers.get('content-type');
        if (contentType && contentType.includes('application/json')) {
            data = await response.json();
        } else {
            const text = await response.text();
            throw new Error(text);
        }

        if (response.ok) {
            showNotification(`채팅방 "${name}"이(가) 생성되었습니다`);
            loadRooms();
            createRoomForm.reset();
            nameInput.focus();
        } else {
            showNotification(data.message || '생성 실패', 'error');
        }
    } catch (error) {
        console.error('Create room failed:', error);
        showNotification('생성 실패, 다시 시도해주세요', 'error');
    } finally {
        submitButton.disabled = false;
        submitButton.textContent = originalText;
    }
});

// 加载聊天室列表
async function loadRooms() {
    try {
        const response = await fetch('/api/chat/rooms', {
            headers: {
                'Authorization': `Bearer ${token}`
            }
        });
        const rooms = await response.json();
        
        // 更新房间数据
        rooms.forEach(room => {
            const existingRoom = roomsData.get(room.roomId);
            if (!existingRoom) {
                roomsData.set(room.roomId, {
                    ...room,
                    hasUnread: false,
                    updateTime: room.lastMessage ? new Date(room.lastMessage.createdAt) : new Date()
                });
            }
        });

        // 对房间进行排序
        const sortedRooms = [...roomsData.entries()]
            .sort((a, b) => {
                const roomA = a[1];
                const roomB = b[1];
                
                // 1. 首先按在线人数排序（降序）
                const onlineCountA = roomA.onlineCount || 0;
                const onlineCountB = roomB.onlineCount || 0;
                if (onlineCountA !== onlineCountB) {
                    return onlineCountB - onlineCountA;
                }
                
                // 2. 如果人数相同，按最后一条消息时间排序
                const lastMessageTimeA = roomA.lastMessage ? new Date(roomA.lastMessage.createdAt) : null;
                const lastMessageTimeB = roomB.lastMessage ? new Date(roomB.lastMessage.createdAt) : null;
                
                if (lastMessageTimeA && lastMessageTimeB) {
                    if (lastMessageTimeA.getTime() !== lastMessageTimeB.getTime()) {
                        return lastMessageTimeB.getTime() - lastMessageTimeA.getTime();
                    }
                } else if (lastMessageTimeA) {
                    return -1;
                } else if (lastMessageTimeB) {
                    return 1;
                }
                
                // 3. 如果最后消息时间也相同或都没有消息，按创建时间排序
                const createTimeA = new Date(roomA.createdAt);
                const createTimeB = new Date(roomB.createdAt);
                return createTimeB.getTime() - createTimeA.getTime();
            })
            .map(([_, room]) => room);

        // 渲染房间列表
        roomsList.innerHTML = `
            ${sortedRooms.map(room => {
                // 处理最后一条消息显示
                let lastMessageHtml = '';
                if (room.lastMessage) {
                    let content = '';
                    if (room.lastMessage.type === 'text') {
                        content = room.lastMessage.content;
                        if (content.length > 50) {
                            content = content.substring(0, 47) + '...';
                        }
                    } else if (room.lastMessage.type === 'image') {
                        content = '이미지';
                    } else if (room.lastMessage.type === 'card') {
                        content = '카드';
                    } else if (room.lastMessage.type === 'payment') {
                        content = '결제 정보';
                    }
                    
                    const messageDate = new Date(room.lastMessage.createdAt);
                    const formattedDate = messageDate.toLocaleString('ko-KR', {
                        year: 'numeric',
                        month: '2-digit',
                        day: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit'
                    });
                    
                    lastMessageHtml = `
                        <div class="last-message">
                            ${room.hasUnread ? '<span class="unread-indicator"></span>' : ''}
                            <div class="message-time">${formattedDate}</div>
                            <div class="message-content">
                                <span class="message-sender">${room.lastMessage.sender === 'admin' ? '관리자' : '사용자'}</span>
                                <span class="message-text">${content}</span>
                            </div>
                        </div>
                    `;
                } else {
                    lastMessageHtml = `
                        <div class="last-message empty">
                            ${room.hasUnread ? '<span class="unread-indicator"></span>' : ''}
                            <div class="message-time"></div>
                            <div class="message-content">
                                <span class="no-message">대화 내용이 없습니다</span>
                            </div>
                        </div>
                    `;
                }
                
                return `
                <div class="room-item">
                    <div class="room-header">
                        <input type="checkbox" 
                               class="room-checkbox ${isSelectMode ? 'show' : ''}" 
                               data-room-id="${room._id}"
                               onchange="toggleRoomSelection(this)">
                        <div class="room-info">
                            <h3>${room.name}</h3>
                            <p class="room-id">${room.roomId}</p>
                            <div class="online-count clickable" id="onlineCount-${room._id}" onclick="showRoomUsers('${room.roomId}', '${room._id}')">
                                접속자 수: ${room.onlineCount || 0}명
                            </div>
                        </div>
                        <div class="room-actions">
                            <button onclick="copyRoomLink('${room.roomId}', 'admin')" class="btn btn-admin-link">관리자 링크</button>
                            <button onclick="copyRoomLink('${room.roomId}', 'user')" class="btn btn-user-link">사용자 링크</button>
                            <button onclick="deleteRoom('${room._id}')" class="btn btn-danger">삭제</button>
                        </div>
                    </div>
                    ${lastMessageHtml}
                </div>
                `;
            }).join('')}`;
            
        // 添加未读标记和排序相关的样式
        if (!document.getElementById('unreadStyles')) {
            const style = document.createElement('style');
            style.id = 'unreadStyles';
            style.textContent = `
                .unread-indicator {
                    width: 8px;
                    height: 8px;
                    background-color: #ff4444;
                    border-radius: 50%;
                    display: inline-block;
                    margin-right: 8px;
                    animation: pulse 2s infinite;
                }
                
                @keyframes pulse {
                    0% {
                        transform: scale(0.95);
                        box-shadow: 0 0 0 0 rgba(255, 68, 68, 0.7);
                    }
                    
                    70% {
                        transform: scale(1);
                        box-shadow: 0 0 0 6px rgba(255, 68, 68, 0);
                    }
                    
                    100% {
                        transform: scale(0.95);
                        box-shadow: 0 0 0 0 rgba(255, 68, 68, 0);
                    }
                }
            `;
            document.head.appendChild(style);
        }
    } catch (error) {
        console.error('Load rooms failed:', error);
        showNotification('채팅방 목록을 불러오지 못했습니다', 'error');
    }
}

// 添加事件委托处理器
roomsList.addEventListener('click', (e) => {
    const button = e.target.closest('button');
    if (!button) return;

    if (button.classList.contains('copy-link')) {
        const roomId = button.dataset.roomId;
        const type = button.dataset.type;
        copyRoomLink(roomId, type);
    } else if (button.classList.contains('delete-room')) {
        const roomId = button.dataset.roomId;
        deleteRoom(roomId);
    }
});

// 复制聊天室链接
async function copyRoomLink(roomId, type) {
    const button = event.target;
    button.disabled = true;

    const baseUrl = window.location.origin;
    const storedPassword = localStorage.getItem('adminPassword');
    const link = type === 'admin' 
        ? `${baseUrl}/${storedPassword}/${roomId}`
        : `${baseUrl}/${roomId}`;

    try {
        if (type === 'admin') {
            const windowName = `adminChat_${roomId}`;
            const existingWindow = window.open('', windowName);
            
            if (existingWindow && !existingWindow.closed && existingWindow.location.href !== 'about:blank') {
                existingWindow.location.href = link;
                existingWindow.focus();
            } else {
                window.open(link, windowName);
            }
            
            // 清除该房间的未读状态
            const roomData = roomsData.get(roomId);
            if (roomData) {
                roomData.hasUnread = false;
                loadRooms();
            }
            
            showNotification(`${roomId} 관리자 채팅방으로 이동했습니다`);
        } else {
            // 用户链接处理保持不变
            if (navigator.clipboard && window.isSecureContext) {
                await navigator.clipboard.writeText(link);
                showNotification(`${roomId} 사용자 링크 복사성공`);
            } else {
                const textArea = document.createElement('textarea');
                textArea.value = link;
                textArea.style.position = 'fixed';
                textArea.style.left = '-999999px';
                textArea.style.top = '-999999px';
                document.body.appendChild(textArea);
                textArea.focus();
                textArea.select();
                
                try {
                    const successful = document.execCommand('copy');
                    if (successful) {
                        showNotification(`${roomId} 사용자 링크 복사성공`);
                    } else {
                        throw new Error('복사 실패');
                    }
                } catch (err) {
                    console.error('Failed to copy text:', err);
                    showNotification('복사 실패, 수동으로 복사해주세요', 'error');
                } finally {
                    textArea.remove();
                }
            }
        }
    } catch (err) {
        console.error('Operation failed:', err);
        showNotification('작업 실패, 다시 시도해주세요', 'error');
    } finally {
        setTimeout(() => {
            button.disabled = false;
        }, 500);
    }
}

// 修改模态框显示/隐藏逻辑
function showModal(modal) {
    modal.style.display = 'flex';
    modal.classList.remove('hidden');
}

function hideModal(modal) {
    modal.style.display = 'none';
    modal.classList.add('hidden');
}

// 删除聊天室
function deleteRoom(roomId) {
    try {
        const button = event.target;
        const roomItemElement = button.closest('.room-item');
        
        if (!roomItemElement) {
            throw new Error('채팅방을 찾을 수 없습니다');
        }
        
        const roomNameElement = roomItemElement.querySelector('h3');
        if (!roomNameElement) {
            throw new Error('채팅방 이름을 찾을 수 없습니다');
        }
        
        roomToDelete = roomId;
        roomToDeleteName = roomNameElement.textContent;
        
        deleteRoomNameSpan.textContent = roomToDeleteName;
        showModal(deleteConfirmModal);
        confirmDeleteBtn.focus();
        
    } catch (error) {
        console.error('Delete room error:', error);
        showNotification(error.message || '채팅방 삭제 중 오류가 발생했습니다', 'error');
    }
}

// 确认删除聊天室
async function confirmDeleteRoom() {
    if (!roomToDelete) return;

    const originalText = confirmDeleteBtn.textContent;
    confirmDeleteBtn.disabled = true;
    confirmDeleteBtn.textContent = '삭제 중...';

    try {
        const response = await fetch(`/api/chat/rooms/${roomToDelete}`, {
            method: 'DELETE',
            headers: {
                'Authorization': `Bearer ${token}`
            }
        });

        let data;
        try {
            data = await response.json();
        } catch (e) {
            // 如果响应不是 JSON 格式，使用默认消息
            data = { message: '삭제 실패' };
        }

        if (response.ok) {
            showNotification(`채팅방 "${roomToDeleteName}"이(가) 삭제되었습니다`);
            loadRooms();
        } else {
            showNotification(data.message || '삭제 실패', 'error');
        }
    } catch (error) {
        console.error('Delete room failed:', error);
        showNotification('삭제 실패, 다시 시도해주세요', 'error');
    } finally {
        confirmDeleteBtn.disabled = false;
        confirmDeleteBtn.textContent = originalText;
        closeDeleteModal();
    }
}

// 关闭删除模态框
function closeDeleteModal() {
    hideModal(deleteConfirmModal);
    roomToDelete = null;
    roomToDeleteName = '';
}

// 取消删除聊天室
function cancelDeleteRoom() {
    closeDeleteModal();
}

// 添加删除确认相关的事件监听器
confirmDeleteBtn.addEventListener('click', confirmDeleteRoom);
cancelDeleteBtn.addEventListener('click', cancelDeleteRoom);

// 添加键盘事件支持
document.addEventListener('keydown', (e) => {
    if (!deleteConfirmModal.classList.contains('hidden')) {
        if (e.key === 'Escape') {
            cancelDeleteRoom();
        } else if (e.key === 'Enter' && !confirmDeleteBtn.disabled) {
            confirmDeleteRoom();
        }
    }
});

// 点击模态框背景关闭
document.querySelectorAll('.modal').forEach(modal => {
    modal.addEventListener('click', (e) => {
        if (e.target === modal) {
            hideModal(modal);
        }
    });
});

// 显示通知
function showNotification(message, type = 'success') {
    // 移除所有现有的通知
    const existingNotifications = document.querySelectorAll('.notification');
    existingNotifications.forEach(notification => notification.remove());

    // 创建新通知
    const notification = document.createElement('div');
    notification.className = `notification ${type}`;
    notification.textContent = message;
    
    // 添加到页面
    document.body.appendChild(notification);

    // 3秒后移除通知
    setTimeout(() => {
        notification.style.opacity = '0';
        setTimeout(() => notification.remove(), 300);
    }, 3000);
}

// 页面切换
function showLoginPage() {
    loginPage.classList.remove('hidden');
    adminPage.classList.add('hidden');
    
    // 关闭 Socket 连接
    if (socket) {
        socket.disconnect();
        socket = null;
    }
}

function showAdminPage() {
    loginPage.classList.add('hidden');
    adminPage.classList.remove('hidden');
}

// 修改账号密码相关事件监听
changeCredentialsBtn.addEventListener('click', () => {
    showModal(changeCredentialsModal);
});

changeCredentialsForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const currentPassword = document.getElementById('currentPassword').value;
    const newUsername = document.getElementById('newUsername').value;
    const newPassword = document.getElementById('newPassword').value;

    try {
        const response = await fetch('/api/auth/change-credentials', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({
                currentPassword,
                newUsername,
                newPassword
            })
        });

        const data = await response.json();

        if (response.ok) {
            showNotification('계정 정보가 변경되었습니다. 새로운 비밀번호로 다시 로그인해주세요.');
            hideModal(changeCredentialsModal);
            changeCredentialsForm.reset();
            // 修改成功后退出登录
            localStorage.removeItem('token');
            token = null;
            showLoginPage();
        } else {
            showNotification(data.message || '변경 실패', 'error');
        }
    } catch (error) {
        console.error('Change credentials failed:', error);
        showNotification('변경 실패, 다시 시도해주세요', 'error');
    }
});

// 取消修改账号密码
document.getElementById('cancelCredentialsBtn').addEventListener('click', () => {
    hideModal(changeCredentialsModal);
});

// 加载安全日志
async function loadSecurityLogs() {
    try {
        const type = logTypeFilter.value;
        const response = await fetch(`/api/auth/security-logs?type=${type}`, {
            headers: {
                'Authorization': `Bearer ${token}`
            }
        });
        const data = await response.json();
        
        securityLogsContainer.innerHTML = data.logs.map(log => `
            <div class="log-entry ${getLogClass(log.message)}">
                <span class="timestamp">${formatDate(log.timestamp)}</span>
                <span class="message">${log.message}</span>
            </div>
        `).join('');
    } catch (error) {
        console.error('Load security logs failed:', error);
        showNotification('보안 로그를 불러올 수 없습니다', 'error');
    }
}

// 加载被封禁的IP
async function loadBannedIPs() {
    try {
        const response = await fetch('/api/auth/banned-ips', {
            headers: {
                'Authorization': `Bearer ${token}`
            }
        });
        
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }
        
        const data = await response.json();
        
        if (!data || !data.bannedIPs) {
            throw new Error('Invalid response format');
        }
        
        bannedIPsContainer.innerHTML = data.bannedIPs.length > 0 
            ? data.bannedIPs.map(ban => `
                <div class="banned-ip">
                    <span class="ip">${ban.ip}</span>
                    <span class="expiry">${formatDate(new Date(ban.expiry))}</span>
                </div>
            `).join('')
            : '<p>차단된 IP가 없습니다</p>';
    } catch (error) {
        console.error('Load banned IPs failed:', error);
        showNotification('차단된 IP 목록을 불러올 수 없습니다', 'error');
        bannedIPsContainer.innerHTML = '<p class="error">차단된 IP 목록을 불러오지 못했습니다.</p>';
    }
}

// 获取日志条目的CSS类
function getLogClass(message) {
    if (message.includes('Blocked malicious') || message.includes('Blocked banned')) {
        return 'blocked';
    }
    if (message.includes('IP banned')) {
        return 'banned';
    }
    return '';
}

// 格式化日期
function formatDate(dateStr) {
    const date = new Date(dateStr);
    return date.toLocaleString('ko-KR', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
    });
}

// 事件监听
securityLogsBtn.addEventListener('click', () => {
    showModal(securityLogsModal);
    loadSecurityLogs();
    loadBannedIPs();
});

closeSecurityLogsBtn.addEventListener('click', () => {
    hideModal(securityLogsModal);
});

logTypeFilter.addEventListener('change', loadSecurityLogs);

refreshLogsBtn.addEventListener('click', () => {
    loadSecurityLogs();
    loadBannedIPs();
});

// 显示支付模态框
async function showPaymentModal() {
    // 首先检查认证状态
    if (!token) {
        showNotification('로그인이 필요합니다', 'error');
        showLoginPage();
        return;
    }

    try {
        // 验证 token
        const verifyResponse = await fetch('/api/auth/verify', {
            headers: {
                'Authorization': `Bearer ${token}`
            }
        });
        const verifyData = await verifyResponse.json();

        if (!verifyData.isValid) {
            localStorage.removeItem('token');
            showNotification('세션이 만료되었습니다. 다시 로그인해주세요', 'error');
            showLoginPage();
            return;
        }

        // token 有效，显示支付模态框
        const paymentModal = document.getElementById('paymentModal');
        if (paymentModal) {
            // 加载现有数据
            loadPaymentTitles();
            paymentModal.classList.remove('hidden');
            paymentModal.style.display = 'flex';
        }
    } catch (error) {
        console.error('Auth verification failed:', error);
        showNotification('인증 확인 중 오류가 발생했습니다', 'error');
    }
}

// 保存支付标题
async function savePaymentTitles() {
    const titles = {
        settings: {
            title1: document.getElementById('title1').value,
            title2: document.getElementById('title2').value,
            title3: document.getElementById('title3').value,
            title4: document.getElementById('title4').value,
            title5: document.getElementById('title5').value,
            lastModified: new Date().toISOString()
        }
    };

    try {
        const response = await fetch('/api/chat/payment/titles', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify(titles)
        });

        if (response.ok) {
            showNotification('결제 정보가 저장되었습니다');
            closePaymentModal();
        } else {
            const data = await response.json();
            throw new Error(data.message || '저장 실패');
        }
    } catch (error) {
        console.error('Save payment titles failed:', error);
        showNotification('저장 실패: ' + error.message, 'error');
    }
}

// 加载支付标题
async function loadPaymentTitles() {
    try {
        const response = await fetch('/api/chat/payment/titles', {
            headers: {
                'Authorization': `Bearer ${token}`
            }
        });

        if (response.ok) {
            const data = await response.json();
            // 填充输入框
            if (data.settings) {
                document.getElementById('title1').value = data.settings.title1 || '';
                document.getElementById('title2').value = data.settings.title2 || '';
                document.getElementById('title3').value = data.settings.title3 || '';
                document.getElementById('title4').value = data.settings.title4 || '';
                document.getElementById('title5').value = data.settings.title5 || '';
            }
        }
    } catch (error) {
        console.error('Load payment titles failed:', error);
        showNotification('결제 정보를 불러오지 못했습니다', 'error');
    }
}

// 关闭支付模态框
function closePaymentModal() {
    const paymentModal = document.getElementById('paymentModal');
    if (paymentModal) {
        paymentModal.classList.add('hidden');
        paymentModal.style.display = 'none';
    }
}

// 初始化
async function init() {
    // 确保所有模态框初始状态为隐藏
    const modals = document.querySelectorAll('.modal');
    modals.forEach(modal => {
        modal.style.display = 'none';
    });
    
    // 检查认证状态
    await checkAuth();
    
    // 初始化 Socket.IO 连接
    initSocketConnection();
}

// 初始化 Socket.IO 连接
function initSocketConnection() {
    if (!token || socket) return;
    
    try {
        console.log('正在连接 Socket.IO...');
        socket = io({
            auth: {
                token: token
            }
        });

        // 连接成功
        socket.on('connect', () => {
            console.log('Socket.IO 连接成功');
            // 加入管理员频道
            socket.emit('joinAdminRoom', { token });
            
            // 连接成功后请求一次在线人数
            socket.emit('requestRoomsOnlineCount');
        });

        // 监听所有可能的在线人数更新事件
        socket.on('updateRoomState', handleOnlineCountUpdate);
        socket.on('updateOnlineCount', handleOnlineCountUpdate);
        socket.on('roomOnlineCountUpdate', handleOnlineCountUpdate);
        socket.on('userJoined', handleOnlineCountUpdate);
        socket.on('userLeft', handleOnlineCountUpdate);
        socket.on('roomsUpdate', handleRoomsUpdate);
        socket.on('adminStats', handleRoomsUpdate);
        
        // 添加用户列表更新事件监听
        initSocketEvents();

        // 断开连接
        socket.on('disconnect', () => {
            console.log('Socket.IO 连接已断开');
            // 尝试重新连接
            setTimeout(() => {
                if (!socket || !socket.connected) {
                    initSocketConnection();
                }
            }, 3000);
        });

        // 连接错误
        socket.on('connect_error', (err) => {
            console.error('Socket.IO 连接错误:', err.message);
        });
    } catch (error) {
        console.error('初始化 Socket.IO 失败:', error);
    }
}

// 处理来自服务器的在线人数更新事件
function handleOnlineCountUpdate(data) {
    console.log('收到在线人数更新:', data);
    
    // 检查数据的不同可能格式
    const roomId = data.roomId || data.id || (data.room ? data.room.roomId : null);
    const onlineCount = data.onlineCount || data.count || data.users || (data.room ? data.room.onlineCount : null);
    
    if (!roomId || onlineCount === undefined) {
        console.log('无效的在线人数数据格式:', data);
        return;
    }
    
    // 更新UI
    updateRoomOnlineCountUI(roomId, onlineCount);
}

// 房间更新处理
function handleRoomsUpdate(data) {
    if (!Array.isArray(data)) return;
    
    // 刷新整个列表
    loadRooms();
}

// 处理来自服务器的房间列表更新事件
function handleRoomsUpdate(data) {
    console.log('收到房间列表更新:', data);
    
    // 检查数据格式
    const rooms = data.rooms || data;
    
    if (!Array.isArray(rooms)) {
        console.log('无效的房间列表数据格式:', data);
        return;
    }
    
    // 遍历所有房间并更新
    rooms.forEach(room => {
        const roomId = room.roomId || room.id;
        const onlineCount = room.onlineCount || room.count || room.users || 0;
        
        if (roomId) {
            updateRoomOnlineCountUI(roomId, onlineCount);
        }
    });
}

// 更新房间在线人数的UI显示
function updateRoomOnlineCountUI(roomId, onlineCount) {
    // 查找对应的房间元素
    const roomElements = document.querySelectorAll('.room-item');
    let found = false;
    
    roomElements.forEach(roomItem => {
        const roomIdElement = roomItem.querySelector('.room-id');
        if (roomIdElement && roomIdElement.textContent === roomId) {
            found = true;
            // 获取房间的MongoDB ID (_id)，它在复选框的data属性中
            const checkbox = roomItem.querySelector('.room-checkbox');
            const roomMongoId = checkbox ? checkbox.getAttribute('data-room-id') : null;
            
            // 尝试通过唯一ID查找，如果找到则更新
            if (roomMongoId) {
                const onlineCountElement = document.getElementById(`onlineCount-${roomMongoId}`);
                if (onlineCountElement) {
                    onlineCountElement.textContent = `접속자 수: ${onlineCount}명`;
                    return;
                }
            }
            
            // 如果通过ID未找到，尝试通过类选择器查找
            const onlineCountElement = roomItem.querySelector('.online-count');
            if (onlineCountElement) {
                onlineCountElement.textContent = `접속자 수: ${onlineCount}명`;
            }
        }
    });
    
    if (!found) {
        console.log(`未找到房间ID为 ${roomId} 的元素，在线人数: ${onlineCount}`);
    }
}

// 定期请求更新
setInterval(() => {
    if (socket && socket.connected) {
        socket.emit('requestRoomsOnlineCount');
    }
}, 10000); // 每10秒主动请求一次更新

// 页面加载完成后初始化
document.addEventListener('DOMContentLoaded', init);

// 导出日志按钮点击事件
document.getElementById('exportLogsBtn').addEventListener('click', async () => {
    try {
        const response = await fetch('/api/auth/security-logs?type=all&limit=1000', {
            headers: {
                'Authorization': `Bearer ${token}`
            }
        });
        const data = await response.json();
        
        // 将日志数据转换为CSV格式
        const csvContent = [
            ['时间', '内容'],
            ...data.logs.map(log => [log.timestamp, log.message])
        ].map(row => row.join(',')).join('\n');
        
        // 创建Blob对象
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = window.URL.createObjectURL(blob);
        
        // 创建下载链接
        const link = document.createElement('a');
        link.setAttribute('href', url);
        link.setAttribute('download', `security_logs_${new Date().toISOString().split('T')[0]}.csv`);
        link.style.display = 'none';
        
        // 触发下载
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        window.URL.revokeObjectURL(url);
        
        showNotification('日志导出成功');
    } catch (error) {
        console.error('Export logs failed:', error);
        showNotification('日志导出失败', 'error');
    }
});

// 生成房间ID按钮点击事件
document.getElementById('generateRoomId').addEventListener('click', () => {
    const numbers = '0123456789';
    const upperLetters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    const lowerLetters = 'abcdefghijklmnopqrstuvwxyz';
    
    // 确保至少包含一个数字、一个大写字母和一个小写字母
    let result = [
        numbers[Math.floor(Math.random() * numbers.length)],
        upperLetters[Math.floor(Math.random() * upperLetters.length)],
        lowerLetters[Math.floor(Math.random() * lowerLetters.length)]
    ];
    
    // 生成第四个字符（随机选择类型）
    const charTypes = [numbers, upperLetters, lowerLetters];
    const selectedType = charTypes[Math.floor(Math.random() * charTypes.length)];
    result.push(selectedType[Math.floor(Math.random() * selectedType.length)]);
    
    // 随机打乱这四个字符的顺序
    for (let i = result.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [result[i], result[j]] = [result[j], result[i]];
    }
    
    document.getElementById('roomId').value = result.join('');
});

// 帮助按钮点击事件
document.getElementById('helpButton').addEventListener('click', () => {
    const roomNameInput = document.getElementById('roomName');
    const currentName = roomNameInput.value.trim();
    
    // 如果当前名称为空，直接添加帮助文本
    if (!currentName) {
        roomNameInput.value = '무엇을 도와드릴까요?';
        return;
    }
    
    // 如果当前名称不包含帮助文本，则添加
    if (!currentName.endsWith('무엇을 도와드릴까요?')) {
        roomNameInput.value = `${currentName} 무엇을 도와드릴까요?`;
    }
    
    // 聚焦输入框并将光标移到末尾
    roomNameInput.focus();
    roomNameInput.setSelectionRange(roomNameInput.value.length, roomNameInput.value.length);
});

// 显示聊天室用户列表
async function showRoomUsers(roomId, roomMongoId) {
    const modal = document.getElementById('usersListModal');
    const usersContainer = document.getElementById('usersListContainer');
    
    // 显示加载中
    usersContainer.innerHTML = '<p class="loading">불러오는 중...</p>';
    showModal(modal);
    
    try {
        console.log(`正在请求房间 ${roomId} 的用户列表，MongoDB ID: ${roomMongoId}`);
        
        // 获取当前URL的基础部分
        let baseUrl = window.location.origin;
        console.log(`当前URL基础: ${baseUrl}`);
        
        // 构建API URL
        let apiUrl = `${baseUrl}/api/chat/rooms/${roomId}/users`;
        
        // 尝试请求数据
        console.log(`尝试请求URL: ${apiUrl}`);
        let response = await fetchWithTimeout(apiUrl, {
            headers: {
                'Authorization': `Bearer ${token}`,
                'Cache-Control': 'no-cache'
            }
        }, 3000).catch(e => {
            console.log(`尝试原始URL失败: ${e.message}`);
            return null;
        });
        
        // 如果第一次请求失败，尝试不同的端口
        if (!response || !response.ok) {
            // 尝试端口10000
            const alternatePort = baseUrl.includes(':3000') ? 
                baseUrl.replace(':3000', ':10000') : 
                baseUrl.includes(':10000') ? 
                    baseUrl.replace(':10000', ':3000') : 
                    `${baseUrl.split(':')[0]}:${baseUrl.split(':')[1]}:10000`;
            
            apiUrl = `${alternatePort}/api/chat/rooms/${roomId}/users`;
            console.log(`尝试备用URL: ${apiUrl}`);
            
            response = await fetchWithTimeout(apiUrl, {
                headers: {
                    'Authorization': `Bearer ${token}`,
                    'Cache-Control': 'no-cache'
                }
            }, 3000).catch(e => {
                console.log(`尝试备用URL失败: ${e.message}`);
                return null;
            });
        }
        
        // 同时获取黑名单列表
        let bannedIPsResponse = await fetchWithTimeout(`${baseUrl}/api/chat/rooms/${roomId}/banned-ips`, {
            headers: {
                'Authorization': `Bearer ${token}`,
                'Cache-Control': 'no-cache'
            }
        }, 3000).catch(e => {
            console.log(`获取黑名单失败(原始URL): ${e.message}`);
            return null;
        });
        
        // 如果黑名单请求失败，尝试不同的端口
        if (!bannedIPsResponse || !bannedIPsResponse.ok) {
            // 尝试端口10000
            const alternatePort = baseUrl.includes(':3000') ? 
                baseUrl.replace(':3000', ':10000') : 
                baseUrl.includes(':10000') ? 
                    baseUrl.replace(':10000', ':3000') : 
                    `${baseUrl.split(':')[0]}:${baseUrl.split(':')[1]}:10000`;
            
            const altBannedIPsUrl = `${alternatePort}/api/chat/rooms/${roomId}/banned-ips`;
            console.log(`尝试备用URL获取黑名单: ${altBannedIPsUrl}`);
            
            bannedIPsResponse = await fetchWithTimeout(altBannedIPsUrl, {
                headers: {
                    'Authorization': `Bearer ${token}`,
                    'Cache-Control': 'no-cache'
                }
            }, 3000).catch(e => {
                console.log(`获取黑名单失败(备用URL): ${e.message}`);
                return null;
            });
        }
        
        // 如果所有请求都失败
        if (!response || !response.ok) {
            let errorText = '서버에서 사용자 정보를 가져오지 못했습니다';
            if (response) {
                try {
                    const errorData = await response.json();
                    errorText = errorData.message || errorText;
                    console.error('错误详情:', errorData);
                } catch (e) {
                    errorText = `${errorText} (${response.status}: ${response.statusText})`;
                }
            }
            throw new Error(errorText);
        }
        
        console.log(`API响应状态: ${response.status}`);
        
        const data = await response.json();
        console.log('收到的用户数据:', data);
        
        const users = data.users || [];
        
        // 处理黑名单数据 - 即使黑名单请求失败也继续显示用户列表
        let bannedIPs = [];
        let hasBannedIPsData = false;
        
        if (bannedIPsResponse && bannedIPsResponse.ok) {
            try {
                const bannedData = await bannedIPsResponse.json();
                bannedIPs = bannedData.bannedIPs || [];
                hasBannedIPsData = true;
                console.log('房间黑名单:', bannedIPs);
            } catch (e) {
                console.error('解析黑名单数据失败:', e);
            }
        } else {
            console.log('获取黑名单失败或无数据，使用空列表继续');
        }
        
        // 如果没有用户且没有黑名单
        if (users.length === 0 && bannedIPs.length === 0) {
            usersContainer.innerHTML = '<p class="no-users">접속 중인 사용자가 없습니다.</p>';
            return;
        }
        
        // 根据是否有黑名单数据决定显示方式
        if (hasBannedIPsData && bannedIPs.length > 0) {
            // 完整UI - 带标签页的用户列表和黑名单
            let tabsHtml = `
                <div class="tabs">
                    <button class="tab-btn active" data-tab="users">사용자 목록 (${users.length})</button>
                    <button class="tab-btn" data-tab="banned">차단된 IP (${bannedIPs.length})</button>
                </div>
            `;
            
            // 用户列表内容
            let usersTableHtml = `
                <div class="tab-content active" id="users-tab">
                    <div class="users-list-header">
                        <h4 class="users-count">접속 중인 사용자: ${users.length}명</h4>
                    </div>
                    <table class="users-table">
                        <thead>
                            <tr>
                                <th style="width: 15%">유형</th>
                                <th style="width: 35%">IP 주소</th>
                                <th style="width: 30%">접속 시간</th>
                                <th style="width: 20%">작업</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${users.map((user, index) => {
                                // 检查IP是否已被封禁
                                const isBanned = bannedIPs.some(ban => ban.ip === user.ip);
                                
                                return `
                                    <tr>
                                        <td>
                                            <span class="user-type ${user.isAdmin ? 'admin' : 'user'}">
                                                ${user.isAdmin ? '관리자' : '사용자'} ${index + 1}
                                            </span>
                                        </td>
                                        <td>${user.ip || '알 수 없음'}</td>
                                        <td>${formatDate(user.connectedAt)}</td>
                                        <td>
                                            ${!isBanned && user.ip && user.ip !== '알 수 없음' ? 
                                                `<button class="ban-btn" onclick="banIP('${roomId}', '${user.ip}')">차단</button>` : 
                                                isBanned ? '<span class="banned-tag">차단됨</span>' : ''
                                            }
                                        </td>
                                    </tr>
                                `;
                            }).join('')}
                        </tbody>
                    </table>
                    ${users.length === 0 ? '<p class="no-users">접속 중인 사용자가 없습니다.</p>' : ''}
                </div>
            `;
            
            // 黑名单列表内容
            let bannedTableHtml = `
                <div class="tab-content" id="banned-tab">
                    <div class="users-list-header">
                        <h4 class="users-count">차단된 IP: ${bannedIPs.length}개</h4>
                    </div>
                    <table class="banned-table">
                        <thead>
                            <tr>
                                <th style="width: 25%">IP 주소</th>
                                <th style="width: 25%">차단 이유</th>
                                <th style="width: 20%">차단 시간</th>
                                <th style="width: 20%">만료일</th>
                                <th style="width: 10%">작업</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${bannedIPs.map(ban => `
                                <tr>
                                    <td><strong>${ban.ip}</strong></td>
                                    <td>${ban.reason || '관리자에 의해 차단됨'}</td>
                                    <td>${formatDate(ban.bannedAt)}</td>
                                    <td>${formatDate(ban.expiry)}</td>
                                    <td>
                                        <button class="unban-btn" onclick="unbanIP('${roomId}', '${ban.ip}')">해제</button>
                                    </td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                </div>
            `;
            
            // 组合所有内容
            usersContainer.innerHTML = tabsHtml + usersTableHtml + bannedTableHtml;
            
            // 添加标签页切换事件
            document.querySelectorAll('.tab-btn').forEach(btn => {
                btn.addEventListener('click', () => {
                    // 切换活跃标签
                    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
                    btn.classList.add('active');
                    
                    // 切换内容
                    const tabId = btn.getAttribute('data-tab');
                    document.querySelectorAll('.tab-content').forEach(content => {
                        content.classList.remove('active');
                    });
                    document.getElementById(`${tabId}-tab`).classList.add('active');
                });
            });
        } else {
            // 简化版UI - 只显示用户列表，没有标签页和黑名单
            let noticeHtml = '';
            if (!hasBannedIPsData) {
                noticeHtml = `<div class="notice error">
                    <strong>알림:</strong> 관리자 권한이 없어 차단 기능을 사용할 수 없습니다.
                </div>`;
            } else if (bannedIPs.length === 0) {
                noticeHtml = `<div class="notice">
                    <strong>알림:</strong> 현재 차단된 IP가 없습니다.
                </div>`;
            }
            
            usersContainer.innerHTML = `
                <div class="users-list-header">
                    <h4 class="users-count">접속 중인 사용자: ${users.length}명</h4>
                </div>
                ${noticeHtml}
                <table class="users-table">
                    <thead>
                        <tr>
                            <th style="width: 15%">유형</th>
                            <th style="width: 35%">IP 주소</th>
                            <th style="width: 30%">접속 시간</th>
                            <th style="width: 20%">작업</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${users.map((user, index) => `
                            <tr>
                                <td>
                                    <span class="user-type ${user.isAdmin ? 'admin' : 'user'}">
                                        ${user.isAdmin ? '관리자' : '사용자'} ${index + 1}
                                    </span>
                                </td>
                                <td>${user.ip || '알 수 없음'}</td>
                                <td>${formatDate(user.connectedAt)}</td>
                                <td>
                                    ${user.ip && user.ip !== '알 수 없음' && hasBannedIPsData ? 
                                        `<button class="ban-btn" onclick="banIP('${roomId}', '${user.ip}')">차단</button>` : 
                                        ''
                                    }
                                </td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
                ${users.length === 0 ? '<p class="no-users">접속 중인 사용자가 없습니다.</p>' : ''}
            `;
        }
        
        // 同时更新在线人数显示
        const roomElements = document.querySelectorAll('.room-item');
        roomElements.forEach(roomItem => {
            const roomIdElement = roomItem.querySelector('.room-id');
            if (roomIdElement && roomIdElement.textContent === data.roomId) {
                const onlineCountElement = roomItem.querySelector('.online-count');
                if (onlineCountElement) {
                    onlineCountElement.textContent = `접속자 수: ${data.users.length}명`;
                }
            }
        });
        
        // 如果Socket连接正常，进行订阅以获取实时更新
        if (socket && socket.connected) {
            console.log(`订阅房间 ${roomId} 的用户更新`);
            socket.emit('subscribeToRoomUsers', { roomId });
        } else {
            console.warn('Socket连接不可用，无法订阅用户更新');
        }
        
    } catch (error) {
        console.error('Failed to load room users:', error);
        usersContainer.innerHTML = `<p class="error">사용자 정보를 불러올 수 없습니다: ${error.message}</p>`;
    }
}

// 拉黑用户IP
async function banIP(roomId, ip) {
    if (!confirm(`정말로 IP ${ip}를 차단하시겠습니까?`)) {
        return;
    }
    
    try {
        const baseUrl = window.location.origin;
        let apiUrl = `${baseUrl}/api/chat/rooms/${roomId}/banned-ips`;
        console.log(`尝试拉黑IP ${ip}，URL: ${apiUrl}`);
        
        let response = await fetchWithTimeout(apiUrl, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({
                ip,
                reason: '관리자에 의해 차단됨',
                days: 30
            })
        }, 3000).catch(e => {
            console.log(`拉黑请求失败(原始URL): ${e.message}`);
            return null;
        });
        
        // 如果第一次请求失败，尝试不同的端口
        if (!response || !response.ok) {
            // 尝试端口10000
            const alternatePort = baseUrl.includes(':3000') ? 
                baseUrl.replace(':3000', ':10000') : 
                baseUrl.includes(':10000') ? 
                    baseUrl.replace(':10000', ':3000') : 
                    `${baseUrl.split(':')[0]}:${baseUrl.split(':')[1]}:10000`;
            
            apiUrl = `${alternatePort}/api/chat/rooms/${roomId}/banned-ips`;
            console.log(`尝试备用URL拉黑: ${apiUrl}`);
            
            response = await fetchWithTimeout(apiUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`
                },
                body: JSON.stringify({
                    ip,
                    reason: '관리자에 의해 차단됨',
                    days: 30
                })
            }, 3000).catch(e => {
                console.log(`拉黑请求失败(备用URL): ${e.message}`);
                return null;
            });
        }
        
        if (!response) {
            throw new Error('서버 연결 실패');
        }
        
        const data = await response.json();
        
        if (response.ok) {
            showNotification(data.message || `IP ${ip}가 성공적으로 차단되었습니다`);
            // 重新加载用户列表
            await showRoomUsers(roomId, getCurrentRoomMongoId(roomId));
        } else {
            throw new Error(data.message || '차단 실패');
        }
    } catch (error) {
        console.error('Ban IP failed:', error);
        showNotification(`IP 차단 실패: ${error.message}`, 'error');
    }
}

// 解除IP封禁
async function unbanIP(roomId, ip) {
    if (!confirm(`정말로 IP ${ip}의 차단을 해제하시겠습니까?`)) {
        return;
    }
    
    try {
        const baseUrl = window.location.origin;
        let apiUrl = `${baseUrl}/api/chat/rooms/${roomId}/banned-ips/${encodeURIComponent(ip)}`;
        console.log(`尝试解除封禁IP ${ip}，URL: ${apiUrl}`);
        
        let response = await fetchWithTimeout(apiUrl, {
            method: 'DELETE',
            headers: {
                'Authorization': `Bearer ${token}`
            }
        }, 3000).catch(e => {
            console.log(`解除封禁请求失败(原始URL): ${e.message}`);
            return null;
        });
        
        // 如果第一次请求失败，尝试不同的端口
        if (!response || !response.ok) {
            // 尝试端口10000
            const alternatePort = baseUrl.includes(':3000') ? 
                baseUrl.replace(':3000', ':10000') : 
                baseUrl.includes(':10000') ? 
                    baseUrl.replace(':10000', ':3000') : 
                    `${baseUrl.split(':')[0]}:${baseUrl.split(':')[1]}:10000`;
            
            apiUrl = `${alternatePort}/api/chat/rooms/${roomId}/banned-ips/${encodeURIComponent(ip)}`;
            console.log(`尝试备用URL解除封禁: ${apiUrl}`);
            
            response = await fetchWithTimeout(apiUrl, {
                method: 'DELETE',
                headers: {
                    'Authorization': `Bearer ${token}`
                }
            }, 3000).catch(e => {
                console.log(`解除封禁请求失败(备用URL): ${e.message}`);
                return null;
            });
        }
        
        if (!response) {
            throw new Error('서버 연결 실패');
        }
        
        const data = await response.json();
        
        if (response.ok) {
            showNotification(data.message || `IP ${ip}의 차단이 해제되었습니다`);
            // 重新加载用户列表
            await showRoomUsers(roomId, getCurrentRoomMongoId(roomId));
        } else {
            throw new Error(data.message || '차단 해제 실패');
        }
    } catch (error) {
        console.error('Unban IP failed:', error);
        showNotification(`IP 차단 해제 실패: ${error.message}`, 'error');
    }
}

// 获取房间的MongoDB ID
function getCurrentRoomMongoId(roomId) {
    const roomItems = document.querySelectorAll('.room-item');
    for (const item of roomItems) {
        const roomIdElement = item.querySelector('.room-id');
        if (roomIdElement && roomIdElement.textContent === roomId) {
            const checkbox = item.querySelector('.room-checkbox');
            if (checkbox) {
                return checkbox.getAttribute('data-room-id');
            }
        }
    }
    return null;
}

// 带超时的fetch函数
function fetchWithTimeout(url, options, timeout = 5000) {
    return Promise.race([
        fetch(url, options),
        new Promise((_, reject) => 
            setTimeout(() => reject(new Error('请求超时')), timeout)
        )
    ]);
}

// 关闭用户列表模态框
function closeUsersModal() {
    const modal = document.getElementById('usersListModal');
    hideModal(modal);
    
    // 取消订阅实时更新
    if (socket && socket.connected) {
        socket.emit('unsubscribeFromRoomUsers');
    }
}

// 添加实时更新用户列表的Socket事件监听
function initSocketEvents() {
    if (!socket) return;
    
    // 监听用户列表更新事件
    socket.on('roomUsersUpdate', (data) => {
        console.log('收到房间用户列表更新:', data);
        
        const modal = document.getElementById('usersListModal');
        // 只有当模态框显示时才更新用户列表
        if (!modal.classList.contains('hidden') && data.roomId && data.users) {
            const usersContainer = document.getElementById('usersListContainer');
            
            if (data.users.length === 0) {
                usersContainer.innerHTML = '<p class="no-users">접속 중인 사용자가 없습니다.</p>';
                return;
            }
            
            // 检查当前是否处于标签页模式
            const tabsElement = usersContainer.querySelector('.tabs');
            const isTabMode = !!tabsElement;
            
            if (isTabMode) {
                // 只更新用户标签页内容，保留黑名单标签页
                const usersTab = document.getElementById('users-tab');
                if (usersTab) {
                    usersTab.innerHTML = `
                        <div class="users-list-header">
                            <h4 class="users-count">접속 중인 사용자: ${data.users.length}명</h4>
                        </div>
                        <table class="users-table">
                            <thead>
                                <tr>
                                    <th style="width: 15%">유형</th>
                                    <th style="width: 35%">IP 주소</th>
                                    <th style="width: 30%">접속 시간</th>
                                    <th style="width: 20%">작업</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${data.users.map((user, index) => `
                                    <tr>
                                        <td>
                                            <span class="user-type ${user.isAdmin ? 'admin' : 'user'}">
                                                ${user.isAdmin ? '관리자' : '사용자'} ${index + 1}
                                            </span>
                                        </td>
                                        <td>${user.ip || '알 수 없음'}</td>
                                        <td>${formatDate(user.connectedAt)}</td>
                                        <td>
                                            <button class="ban-btn" onclick="banIP('${data.roomId}', '${user.ip}')">차단</button>
                                        </td>
                                    </tr>
                                `).join('')}
                            </tbody>
                        </table>
                        ${data.users.length === 0 ? '<p class="no-users">접속 중인 사용자가 없습니다.</p>' : ''}
                    `;
                    
                    // 更新标签页上的数字
                    const usersTabBtn = document.querySelector('.tab-btn[data-tab="users"]');
                    if (usersTabBtn) {
                        usersTabBtn.textContent = `사용자 목록 (${data.users.length})`;
                    }
                }
            } else {
                // 普通模式下替换整个内容
                usersContainer.innerHTML = `
                    <div class="users-list-header">
                        <h4 class="users-count">접속 중인 사용자: ${data.users.length}명</h4>
                    </div>
                    <table class="users-table">
                        <thead>
                            <tr>
                                <th style="width: 15%">유형</th>
                                <th style="width: 35%">IP 주소</th>
                                <th style="width: 30%">접속 시간</th>
                                <th style="width: 20%">작업</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${data.users.map((user, index) => `
                                <tr>
                                    <td>
                                        <span class="user-type ${user.isAdmin ? 'admin' : 'user'}">
                                            ${user.isAdmin ? '관리자' : '사용자'} ${index + 1}
                                        </span>
                                    </td>
                                    <td>${user.ip || '알 수 없음'}</td>
                                    <td>${formatDate(user.connectedAt)}</td>
                                    <td>
                                        <button class="ban-btn" onclick="banIP('${data.roomId}', '${user.ip}')">차단</button>
                                    </td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                `;
            }
            
            // 同时更新在线人数显示
            const roomElements = document.querySelectorAll('.room-item');
            roomElements.forEach(roomItem => {
                const roomIdElement = roomItem.querySelector('.room-id');
                if (roomIdElement && roomIdElement.textContent === data.roomId) {
                    const onlineCountElement = roomItem.querySelector('.online-count');
                    if (onlineCountElement) {
                        onlineCountElement.textContent = `접속자 수: ${data.users.length}명`;
                    }
                }
            });
        }
    });

    // 添加最后消息更新事件监听
    socket.on('roomLastMessageUpdate', (data) => {
        console.log('收到房间最后消息更新:', data);
        const { roomId, lastMessage, hasUnread, updateTime } = data;
        
        // 更新房间数据
        const roomData = roomsData.get(roomId) || {};
        roomsData.set(roomId, {
            ...roomData,
            lastMessage,
            hasUnread: true,
            updateTime: new Date(updateTime)
        });
        
        // 重新加载房间列表以更新显示和排序
        loadRooms();
    });

    // 监听清除未读状态事件
    socket.on('clearUnread', (data) => {
        const { roomId } = data;
        const roomData = roomsData.get(roomId);
        if (roomData) {
            roomData.hasUnread = false;
            loadRooms();
        }
    });
}

// 添加样式，使在线人数区域看起来可点击
document.addEventListener('DOMContentLoaded', () => {
    const style = document.createElement('style');
    style.textContent = `
        .online-count.clickable {
            cursor: pointer;
            text-decoration: underline;
            color: #0066cc;
            transition: color 0.2s;
            font-weight: bold;
            display: inline-flex;
            align-items: center;
        }
        .online-count.clickable:hover {
            color: #004499;
            text-decoration: underline;
        }
        
        /* 最后一条消息样式 */
        .last-message {
            margin-top: 8px;
            padding: 8px 10px;
            background-color: #f8f9fa;
            border-radius: 6px;
            font-size: 13px;
            line-height: 1.4;
            border-left: 3px solid #ddd;
            overflow: hidden;
            max-width: 100%;
        }
        
        .last-message.empty {
            color: #999;
            font-style: italic;
            background-color: #f5f5f5;
            border-left-color: #ccc;
        }
        
        .message-sender {
            font-weight: bold;
            color: #2c3e50;
            margin-right: 5px;
        }
        
        .message-content {
            color: #444;
            word-break: break-word;
        }
        
        .message-time {
            display: block;
            margin-top: 4px;
            font-size: 11px;
            color: #777;
            text-align: right;
        }
        
        /* 用户类型样式 */
        .user-type {
            padding: 4px 8px;
            border-radius: 4px;
            font-size: 13px;
            font-weight: 500;
            display: inline-flex;
            align-items: center;
            gap: 5px;
        }
        .user-type.admin {
            background-color: #fef3c7;
            color: #92400e;
        }
        .user-type.user {
            background-color: #e6f3ff;
            color: #0066cc;
        }
        
        .users-list-container {
            max-height: 500px;
            overflow-y: auto;
            padding: 10px;
        }
        
        .users-table, .banned-table {
            width: 100%;
            border-collapse: collapse;
            box-shadow: 0 1px 3px rgba(0,0,0,0.1);
            border-radius: 5px;
            overflow: hidden;
            font-size: 14px;
        }
        .users-table th, .users-table td,
        .banned-table th, .banned-table td {
            padding: 10px 15px;
            border: 1px solid #e0e0e0;
            text-align: left;
        }
        .users-table th, .banned-table th {
            background-color: #f5f7fa;
            color: #444;
            font-weight: 600;
            position: sticky;
            top: 0;
            box-shadow: 0 1px 2px rgba(0,0,0,0.1);
            z-index: 10;
        }
        .users-table tr:nth-child(even), 
        .banned-table tr:nth-child(even) {
            background-color: #f9f9f9;
        }
        .users-table tr:hover,
        .banned-table tr:hover {
            background-color: #f0f4ff;
        }
        .loading, .no-users, .error, .no-banned {
            text-align: center;
            padding: 20px;
            color: #666;
            font-style: italic;
        }
        .error {
            color: #e74c3c;
            background-color: #fdf3f2;
            padding: 12px;
            border-radius: 4px;
            margin: 10px 0;
        }
        
        /* 标签页样式 */
        .tabs {
            display: flex;
            margin-bottom: 15px;
            border-bottom: 1px solid #ddd;
            gap: 4px;
        }
        .tab-btn {
            padding: 10px 20px;
            background: #f5f5f5;
            border: 1px solid #ddd;
            border-bottom: none;
            cursor: pointer;
            border-top-left-radius: 6px;
            border-top-right-radius: 6px;
            transition: all 0.2s;
            display: flex;
            align-items: center;
            gap: 5px;
            font-size: 14px;
        }
        .tab-btn:first-child::before {
            content: '';
        }
        .tab-btn:last-child::before {
            content: '';
        }
        .tab-btn.active {
            background: #fff;
            border-bottom: 1px solid #fff;
            margin-bottom: -1px;
            font-weight: bold;
            color: #2c3e50;
        }
        .tab-btn:hover:not(.active) {
            background: #e9ecef;
        }
        .tab-content {
            display: none;
            animation: fadeIn 0.3s;
        }
        .tab-content.active {
            display: block;
        }
        @keyframes fadeIn {
            from { opacity: 0; }
            to { opacity: 1; }
        }
        
        /* 拉黑/解封按钮样式 */
        .ban-btn, .unban-btn {
            padding: 6px 12px;
            border: none;
            border-radius: 4px;
            cursor: pointer;
            font-size: 13px;
            font-weight: 500;
            transition: background-color 0.2s, transform 0.1s;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 5px;
        }
        .ban-btn {
            background-color: #e74c3c;
            color: white;
        }
        .ban-btn::before {
            content: '';
        }
        .ban-btn:hover {
            background-color: #c0392b;
            transform: translateY(-1px);
        }
        .ban-btn:active {
            transform: translateY(0);
        }
        .unban-btn {
            background-color: #3498db;
            color: white;
        }
        .unban-btn::before {
            content: '';
        }
        .unban-btn:hover {
            background-color: #2980b9;
            transform: translateY(-1px);
        }
        .unban-btn:active {
            transform: translateY(0);
        }
        .banned-tag {
            background-color: #e74c3c;
            color: white;
            padding: 3px 8px;
            border-radius: 4px;
            font-size: 12px;
            display: inline-flex;
            align-items: center;
            gap: 4px;
        }
        .banned-tag::before {
            content: '';
        }
        
        /* 模态框样式增强 */
        #usersListModal .modal-content {
            width: 85%;
            max-width: 900px;
            border-radius: 8px;
            box-shadow: 0 5px 15px rgba(0,0,0,0.2);
            position: relative;
        }
        #usersListModal .modal-header {
            background-color: #f8f9fa;
            padding: 15px 20px;
            border-bottom: 1px solid #e0e0e0;
            border-top-left-radius: 8px;
            border-top-right-radius: 8px;
            display: flex;
            justify-content: space-between;
            align-items: center;
        }
        #usersListModal .modal-header h3 {
            margin: 0;
            color: #2c3e50;
            display: flex;
            align-items: center;
            gap: 8px;
        }
        #usersListModal .modal-header h3::before {
            content: '';
        }
        #usersListModal .modal-body {
            padding: 20px;
        }
        .users-list-header {
            display: flex;
            justify-content: space-between;
            align-items: center;
            margin-bottom: 15px;
        }
        .users-count {
            font-size: 16px;
            font-weight: 500;
            color: #2c3e50;
            margin: 0;
        }
        .users-list-actions {
            display: flex;
            gap: 10px;
        }
        .notice {
            background-color: #f8f9fa;
            border-left: 4px solid #3498db;
            padding: 10px 15px;
            margin: 10px 0;
            border-radius: 4px;
            font-size: 13px;
        }
        .notice.error {
            border-left-color: #e74c3c;
            background-color: #fdf3f2;
        }
        .close-btn {
            font-size: 22px;
            font-weight: bold;
            color: #666;
            cursor: pointer;
            width: 30px;
            height: 30px;
            display: flex;
            align-items: center;
            justify-content: center;
            border-radius: 50%;
            transition: all 0.2s;
        }
        .close-btn:hover {
            color: #333;
            background-color: #e9e9e9;
        }
    `;
    document.head.appendChild(style);
});

document.addEventListener('DOMContentLoaded', function() {
    const style = document.createElement('style');
    style.textContent = `
        .room-item {
            height: 120px;
            display: flex;
            flex-direction: column;
            margin-bottom: 10px;
            border: 1px solid #e0e0e0;
            border-radius: 8px;
            overflow: hidden;
        }

        .room-header {
            height: 80px;
            padding: 10px;
            display: flex;
            justify-content: space-between;
            align-items: center;
            background: #f8f9fa;
            border-bottom: 1px solid #e0e0e0;
        }

        .last-message {
            height: 40px;
            padding: 0 10px;
            display: flex;
            align-items: center;
            background: #fff;
            gap: 8px;
            justify-content: flex-start;
        }

        .last-message.empty {
            color: #999;
            font-style: italic;
        }

        .message-time {
            min-width: 80px;
            color: #666;
            font-size: 0.85em;
            text-align: left;
        }

        .message-content {
            flex: 1;
            display: flex;
            align-items: center;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }

        .message-sender {
            color: #1a73e8;
            margin-right: 8px;
            font-weight: 500;
            white-space: nowrap;
        }

        .message-text {
            color: #333;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }

        .no-message {
            color: #999;
        }
    `;
    document.head.appendChild(style);
});